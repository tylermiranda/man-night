import { buildWhatsNewPayload } from './changelog';
import {
  buildDirectionsUrl,
  syncDinnerToCalendar,
  type CalendarSyncOptions,
} from './gcal';
import { sendWebPushToSubscribers } from './push';
import type {
  AllowedPhotoMime,
  BeerListPayload,
  BeerStats,
  BeerViewRow,
  DinnerCommentViewRow,
  DinnerRow,
  DinnerStatus,
  Env,
  HostFavoritePlace,
  HostStatRow,
  LuckyPool,
  MealPhotoViewRow,
  NightVoteViewRow,
  PlacePriceStats,
  PlaceVisitPrice,
  RatingViewRow,
  RestaurantClosingFlagRow,
  RestaurantRow,
  RestaurantSyncPayload,
  RestaurantSyncRunRow,
  RotationOverrideViewRow,
  SelloutLogRow,
  SelloutStatRow,
  TrackableDinnerRow,
  UserRow,
} from './types';

async function recalcRestaurantAvgRating(db: D1Database, restaurantId: number | null): Promise<void> {
  if (!restaurantId) return;
  await db
    .prepare(
      `UPDATE restaurants
       SET avg_rating = (SELECT ROUND(AVG(score), 2) FROM ratings WHERE restaurant_id = ?)
       WHERE id = ?`,
    )
    .bind(restaurantId, restaurantId)
    .run();
}

function pickRandomIndex(max: number): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] % max;
}

export function shuffleRandom<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = pickRandomIndex(i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function addDaysToIsoDate(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function formatShortDate(isoDate: string): string {
  if (!isoDate) return '';
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

export const VALID_WEEKDAYS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

export type WeekdayName = (typeof VALID_WEEKDAYS)[number];

const WEEKDAY_TO_ISO_NUM: Record<WeekdayName, number> = {
  Monday: 1,
  Tuesday: 2,
  Wednesday: 3,
  Thursday: 4,
  Friday: 5,
  Saturday: 6,
  Sunday: 7,
};

export function normalizeWeekday(raw: unknown): WeekdayName {
  if (typeof raw !== 'string') {
    throw new Error('Invalid day of week (expected Monday through Sunday)');
  }
  const clean = raw.trim().toLowerCase();
  const matched = VALID_WEEKDAYS.find((d) => d.toLowerCase() === clean);
  if (!matched) {
    throw new Error('Invalid day of week (expected Monday through Sunday)');
  }
  return matched;
}

export function parseOptionalWeekday(raw: unknown): WeekdayName | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw === 'string' && raw.trim() === '') return undefined;
  return normalizeWeekday(raw);
}

function resolveTargetWeekday(existingDay: string, explicit?: WeekdayName): WeekdayName {
  if (explicit) return explicit;
  try {
    return normalizeWeekday(existingDay);
  } catch {
    return 'Tuesday';
  }
}

export function getDateForWeekdayInIsoWeek(isoDate: string, targetDay: WeekdayName): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const currentIsoDow = dt.getUTCDay() || 7;
  return addDaysToIsoDate(isoDate, WEEKDAY_TO_ISO_NUM[targetDay] - currentIsoDow);
}

export function normalizeStartTime(raw: string): string {
  const trimmed = String(raw || '').trim();
  const match = /^(\d{1,2}):(\d{2})$/.exec(trimmed);
  if (!match) {
    throw new Error('Invalid start time (expected HH:MM)');
  }
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    throw new Error('Start time must be between 00:00 and 23:59');
  }
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatTime12h(hhmm: string): string {
  const raw = String(hhmm || '18:30').trim();
  const match = /^(\d{1,2}):(\d{2})$/.exec(raw);
  if (!match) return raw || '6:30 PM';
  const h = Number(match[1]);
  const m = Number(match[2]);
  const period = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, '0')} ${period}`;
}

function parseHHMMToMinutes(hhmm: string): number {
  const [h, m] = String(hhmm || '18:30')
    .split(':')
    .map((n) => parseInt(n, 10));
  return (Number.isFinite(h) ? h : 18) * 60 + (Number.isFinite(m) ? m : 30);
}

function getCentralMinutesOfDay(now = new Date(), timeZone = 'America/Chicago'): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(now);
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const hour = Number(map.hour) % 24;
  const minute = Number(map.minute);
  return hour * 60 + minute;
}

export async function isFutureDinner(
  db: D1Database,
  dinner: { id: number; dinner_date: string },
  timeZone = 'America/Chicago',
): Promise<boolean> {
  const active = await getActiveDinner(db);
  if (active) {
    return dinner.id !== active.id && dinner.dinner_date >= active.dinner_date;
  }
  const todayStr = getCentralDateStr(new Date(), timeZone);
  return dinner.dinner_date > todayStr;
}

export function getCentralDateStr(now = new Date(), timeZone = 'America/Chicago'): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  return `${map.year}-${map.month}-${map.day}`;
}

export function safeRestaurantSelectSql(alias = 'r'): string {
  return `${alias}.id, ${alias}.slug, ${alias}.name, ${alias}.address, ${alias}.city, ${alias}.lat, ${alias}.lng, ${alias}.google_place_id,
         CASE
           WHEN ${alias}.last_visited IS NOT NULL AND ${alias}.last_visited > ?
           THEN (SELECT COUNT(*) FROM dinners d WHERE d.restaurant_id = ${alias}.id AND d.status = 'completed' AND d.dinner_date <= ?)
           ELSE ${alias}.visit_count
         END AS visit_count,
         CASE
           WHEN ${alias}.last_visited IS NOT NULL AND ${alias}.last_visited > ?
           THEN (SELECT MAX(d.dinner_date) FROM dinners d WHERE d.restaurant_id = ${alias}.id AND d.status = 'completed' AND d.dinner_date <= ?)
           ELSE ${alias}.last_visited
         END AS last_visited,
         ${alias}.avg_rating, ${alias}.created_at,
         ${alias}.is_closed, ${alias}.closed_at, ${alias}.closed_reason, ${alias}.closed_source_url,
         ${alias}.status_locked, ${alias}.source, ${alias}.source_external_id, ${alias}.source_url,
         ${alias}.cuisine, ${alias}.discovered_at,
         ${alias}.eb_review_url, ${alias}.eb_review_date, ${alias}.eb_review_title`;
}

export function isoWeekKey(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((dt.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'place';
}

export async function getActiveDinner(db: D1Database): Promise<DinnerRow | null> {
  const next = await db
    .prepare(
      `SELECT * FROM dinners
       WHERE is_historical = 0
         AND status != 'completed'
         AND (status != 'cancelled' OR cancelled_archived_at IS NULL)
       ORDER BY dinner_date ASC
       LIMIT 1`,
    )
    .first<DinnerRow>();
  if (next) return next;

  return db
    .prepare(
      `SELECT * FROM dinners
       WHERE is_historical = 0
         AND status != 'cancelled'
       ORDER BY dinner_date DESC
       LIMIT 1`,
    )
    .first<DinnerRow>();
}

/**
 * Draws 4 random places from club history, skipping any venue visited in the last 8 weeks (56 days).
 */
export async function drawFourRandomPlaces(db: D1Database, referenceDate: string): Promise<RestaurantRow[]> {
  const cutoffDate = addDaysToIsoDate(referenceDate, -56);
  const candidates = await db
    .prepare(
      `SELECT r.* FROM restaurants r
       WHERE r.visit_count >= 1
         AND r.is_closed = 0
         AND (r.last_visited IS NULL OR r.last_visited < ?)
         AND NOT EXISTS (
           SELECT 1 FROM dinners d
           WHERE d.restaurant_id = r.id
             AND d.status != 'cancelled'
             AND d.dinner_date >= ?
             AND d.dinner_date < ?
         )
       ORDER BY r.visit_count DESC, r.id ASC`,
    )
    .bind(cutoffDate, cutoffDate, referenceDate)
    .all<RestaurantRow>();

  const rows = candidates.results ?? [];
  if (rows.length >= 4) {
    return shuffleRandom(rows).slice(0, 4);
  }

  // Fallback only if fewer than 4 open visited venues exist outside 8-week cooldown
  const openVisited = await db
    .prepare('SELECT * FROM restaurants WHERE is_closed = 0 AND visit_count >= 1 ORDER BY id ASC')
    .all<RestaurantRow>();
  if ((openVisited.results ?? []).length >= 4) {
    return shuffleRandom(openVisited.results ?? []).slice(0, 4);
  }

  const allOpenRows = await db.prepare('SELECT * FROM restaurants WHERE is_closed = 0 ORDER BY id ASC').all<RestaurantRow>();
  return shuffleRandom(allOpenRows.results ?? []).slice(0, 4);
}

/**
 * Draws 1–6 random places for "I'm Feeling Lucky" (single pick or poll shortlist),
 * excluding closed venues, respecting the 8-week cooldown, avoiding spots already
 * scheduled in the next 8 weeks, and supporting an "untried" pool for 0-visit spots.
 */
export async function drawLuckyPlaces(
  db: D1Database,
  options: {
    dinnerId?: number | null;
    referenceDate: string;
    todayStr: string;
    count: number;
    pool?: LuckyPool;
    excludeIds?: number[];
  },
): Promise<{
  places: RestaurantRow[];
  poolRequested: LuckyPool;
  poolUsed: LuckyPool | 'fallback_any' | 'fallback_all';
  eligibleCount: number;
}> {
  const cutoff56 = addDaysToIsoDate(options.referenceDate, -56);
  const futureCutoff56 = addDaysToIsoDate(options.referenceDate, 56);
  const comebackCutoff = addDaysToIsoDate(options.referenceDate, -730);

  type LuckyQueryRow = RestaurantRow & { in_recent_window: number };
  const rawRows = (
    await db
      .prepare(
        `SELECT ${safeRestaurantSelectSql('r')},
                (SELECT COUNT(*) FROM ratings rt WHERE rt.restaurant_id = r.id) AS rating_count,
                EXISTS (
                  SELECT 1 FROM dinners d
                  WHERE d.restaurant_id = r.id
                    AND d.id != ?
                    AND d.status != 'cancelled'
                    AND d.dinner_date >= ?
                    AND d.dinner_date <= ?
                ) AS in_recent_window
         FROM restaurants r
         WHERE r.is_closed = 0
         ORDER BY visit_count DESC, r.id ASC`,
      )
      .bind(
        options.todayStr,
        options.todayStr,
        options.todayStr,
        options.todayStr,
        options.dinnerId ?? -1,
        cutoff56,
        futureCutoff56,
      )
      .all<LuckyQueryRow>()
  ).results ?? [];

  const allCleanRows: RestaurantRow[] = [];
  const cooldownEligible: RestaurantRow[] = [];
  for (const row of rawRows) {
    const { in_recent_window, ...clean } = row;
    allCleanRows.push(clean);
    const isCooldownEligible = (!clean.last_visited || clean.last_visited < cutoff56) && !in_recent_window;
    if (isCooldownEligible) {
      cooldownEligible.push(clean);
    }
  }

  const visitedCooldownEligible = cooldownEligible.filter((r) => (r.visit_count || 0) >= 1);
  const visitedAllOpen = allCleanRows.filter((r) => (r.visit_count || 0) >= 1);
  const untriedOpen = cooldownEligible.filter((r) => (r.visit_count || 0) === 0);

  const poolRequested: LuckyPool = options.pool || 'any';
  let primaryPool: RestaurantRow[];
  if (poolRequested === 'regulars') {
    primaryPool = visitedCooldownEligible.filter((r) => (r.visit_count || 0) >= 5);
  } else if (poolRequested === 'comeback') {
    primaryPool = visitedCooldownEligible.filter(
      (r) => (r.visit_count || 0) >= 3 && Boolean(r.last_visited && r.last_visited <= comebackCutoff),
    );
  } else if (poolRequested === 'top_rated') {
    primaryPool = visitedCooldownEligible.filter((r) => r.avg_rating !== null && Number(r.avg_rating) >= 4);
  } else if (poolRequested === 'untried') {
    primaryPool = untriedOpen;
  } else {
    primaryPool = visitedCooldownEligible;
  }

  const eligibleCount = primaryPool.length;
  const targetCount = Math.max(1, Math.min(6, Math.trunc(options.count)));
  const excludeSet = new Set(
    (options.excludeIds || []).map(Number).filter((n) => Number.isInteger(n) && n > 0),
  );
  const selected: RestaurantRow[] = [];
  const chosenIds = new Set<number>();

  const appendFrom = (poolRows: RestaurantRow[]) => {
    if (selected.length >= targetCount) return;
    const fresh = shuffleRandom(poolRows.filter((r) => !chosenIds.has(r.id) && !excludeSet.has(r.id)));
    for (const r of fresh) {
      if (selected.length >= targetCount) break;
      chosenIds.add(r.id);
      selected.push(r);
    }
    if (selected.length < targetCount) {
      const wrapped = shuffleRandom(poolRows.filter((r) => !chosenIds.has(r.id)));
      for (const r of wrapped) {
        if (selected.length >= targetCount) break;
        chosenIds.add(r.id);
        selected.push(r);
      }
    }
  };

  appendFrom(primaryPool);
  let poolUsed: LuckyPool | 'fallback_any' | 'fallback_all' = poolRequested;
  if (selected.length < targetCount) {
    poolUsed = 'fallback_any';
    appendFrom(visitedCooldownEligible.length > 0 ? visitedCooldownEligible : cooldownEligible);
  }
  if (selected.length < targetCount) {
    poolUsed = 'fallback_all';
    appendFrom(visitedAllOpen.length >= targetCount ? visitedAllOpen : allCleanRows);
  }

  return {
    places: selected,
    poolRequested,
    poolUsed,
    eligibleCount,
  };
}

export async function getNightVotesForDinner(db: D1Database, dinnerId: number): Promise<NightVoteViewRow[]> {
  const rows = await db
    .prepare(
      `SELECT nv.user_slug, u.name AS user_name, nv.choice, nv.reason, nv.voted_at
       FROM night_votes nv
       LEFT JOIN users u ON u.slug = nv.user_slug
       WHERE nv.dinner_id = ?
       ORDER BY nv.voted_at ASC, nv.id ASC`,
    )
    .bind(dinnerId)
    .all<NightVoteViewRow>();
  return rows.results ?? [];
}

export async function getNightVotesForDinners(
  db: D1Database,
  dinnerIds: number[],
): Promise<Map<number, NightVoteViewRow[]>> {
  const grouped = new Map<number, NightVoteViewRow[]>();
  const uniqueIds = Array.from(
    new Set(dinnerIds.map(Number).filter((id) => Number.isInteger(id) && id > 0)),
  );
  if (uniqueIds.length === 0) return grouped;

  const chunkSize = 80;
  for (let i = 0; i < uniqueIds.length; i += chunkSize) {
    const chunk = uniqueIds.slice(i, i + chunkSize);
    const placeholders = chunk.map(() => '?').join(',');
    const rows =
      (
        await db
          .prepare(
            `SELECT nv.dinner_id, nv.user_slug, u.name AS user_name, nv.choice, nv.reason, nv.voted_at
             FROM night_votes nv
             LEFT JOIN users u ON u.slug = nv.user_slug
             WHERE nv.dinner_id IN (${placeholders})
             ORDER BY nv.voted_at ASC, nv.id ASC`,
          )
          .bind(...chunk)
          .all<NightVoteViewRow & { dinner_id: number }>()
      ).results ?? [];

    for (const row of rows) {
      const id = Number(row.dinner_id);
      const list = grouped.get(id) ?? [];
      list.push({
        user_slug: row.user_slug,
        user_name: row.user_name ?? null,
        choice: row.choice,
        reason: row.reason ?? '',
        voted_at: row.voted_at,
      });
      grouped.set(id, list);
    }
  }
  return grouped;
}

export async function castNightVote(
  db: D1Database,
  dinnerId: number,
  userSlug: string,
  choice: 'tuesday' | 'wednesday' | 'both',
  reason?: string,
): Promise<{
  tuesday: number;
  wednesday: number;
  both: number;
  userChoice: 'tuesday' | 'wednesday' | 'both';
  reason: string;
  nightVotes: NightVoteViewRow[];
}> {
  const dinner = await db.prepare('SELECT id, status FROM dinners WHERE id = ?').bind(dinnerId).first<{ id: number; status: string }>();
  if (!dinner) throw new Error('Dinner not found');
  if (dinner.status === 'cancelled') throw new Error('This night has been cancelled');

  const hasReason = typeof reason === 'string';
  const cleanReason = hasReason ? reason.trim().slice(0, 200) : '';

  await db
    .prepare(
      `INSERT INTO night_votes (dinner_id, user_slug, choice, reason, voted_at)
       VALUES (?, ?, ?, ?, datetime('now'))
       ON CONFLICT(dinner_id, user_slug)
       DO UPDATE SET
         choice = excluded.choice,
         reason = CASE WHEN ? = 1 THEN excluded.reason ELSE night_votes.reason END,
         voted_at = datetime('now')`,
    )
    .bind(dinnerId, userSlug, choice, cleanReason, hasReason ? 1 : 0)
    .run();

  const nightVotes = await getNightVotesForDinner(db, dinnerId);

  let tuesday = 0;
  let wednesday = 0;
  let both = 0;
  let savedReason = '';
  for (const row of nightVotes) {
    if (row.choice === 'tuesday') tuesday += 1;
    if (row.choice === 'wednesday') wednesday += 1;
    if (row.choice === 'both') {
      tuesday += 1;
      wednesday += 1;
      both += 1;
    }
    if (row.user_slug === userSlug) savedReason = row.reason || '';
  }
  return { tuesday, wednesday, both, userChoice: choice, reason: savedReason, nightVotes };
}

function parseIdListJson(raw: string | null | undefined): number[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(Number).filter((n) => Number.isInteger(n) && n > 0);
  } catch {
    return [];
  }
}

async function syncRatingsForDinnerPlace(
  db: D1Database,
  dinnerId: number,
  newRestaurantId: number,
  prevRestaurantId: number | null,
): Promise<void> {
  await db.prepare('UPDATE ratings SET restaurant_id = ? WHERE dinner_id = ?')
    .bind(newRestaurantId, dinnerId)
    .run();
  await db.prepare('UPDATE meal_photos SET restaurant_id = ? WHERE dinner_id = ?')
    .bind(newRestaurantId, dinnerId)
    .run();
  await recalcRestaurantAvgRating(db, newRestaurantId);
  if (prevRestaurantId && prevRestaurantId !== newRestaurantId) {
    await recalcRestaurantAvgRating(db, prevRestaurantId);
  }
}

async function syncCalendarAndPersistEventId(
  env: Env,
  dinner: DinnerRow,
  restaurant: RestaurantRow | null,
  options: CalendarSyncOptions = {},
): Promise<{ synced: boolean; eventId?: string; reason?: string }> {
  const cal = await syncDinnerToCalendar(env, dinner, restaurant, options);
  if (cal.eventId && cal.eventId !== dinner.gcal_event_id) {
    await env.DB.prepare('UPDATE dinners SET gcal_event_id = ? WHERE id = ?').bind(cal.eventId, dinner.id).run();
    dinner.gcal_event_id = cal.eventId;
  }
  return cal;
}

export async function syncCurrentAndUpcomingCalendar(env: Env): Promise<
  Array<{
    dinnerId: number;
    weekKey: string;
    dinnerDate: string;
    status: string;
    synced: boolean;
    eventId?: string;
    reason?: string;
  }>
> {
  const rows =
    (
      await env.DB.prepare(
        `SELECT * FROM dinners
         WHERE is_historical = 0
           AND cancelled_archived_at IS NULL
           AND status != 'completed'
         ORDER BY dinner_date ASC`,
      ).all<DinnerRow>()
    ).results ?? [];

  const results = [];
  for (const dinner of rows) {
    const place = dinner.restaurant_id
      ? await env.DB.prepare('SELECT * FROM restaurants WHERE id = ?').bind(dinner.restaurant_id).first<RestaurantRow>()
      : null;
    const cal = await syncCalendarAndPersistEventId(env, dinner, place, {
      createIfMissing: Boolean(place) || dinner.status !== 'scheduled',
    });
    results.push({
      dinnerId: dinner.id,
      weekKey: dinner.week_key,
      dinnerDate: dinner.dinner_date,
      status: dinner.status,
      synced: cal.synced,
      eventId: cal.eventId,
      reason: cal.reason,
    });
  }
  return results;
}

/**
 * Locks the dinner night. Tuesday wins ties per Man Night rules.
 */
export async function lockNight(env: Env, dinnerId: number): Promise<DinnerRow | null> {
  const dinner = await env.DB.prepare('SELECT * FROM dinners WHERE id = ?').bind(dinnerId).first<DinnerRow>();
  if (!dinner || dinner.status === 'cancelled') return null;

  const votes = await env.DB.prepare(
    'SELECT choice, COUNT(*) AS cnt FROM night_votes WHERE dinner_id = ? GROUP BY choice',
  )
    .bind(dinnerId)
    .all<{ choice: string; cnt: number }>();

  let tue = 0;
  let wed = 0;
  for (const row of votes.results ?? []) {
    if (row.choice === 'tuesday') tue += Number(row.cnt);
    if (row.choice === 'wednesday') wed += Number(row.cnt);
    if (row.choice === 'both') {
      tue += Number(row.cnt);
      wed += Number(row.cnt);
    }
  }

  const winningDay: 'Tuesday' | 'Wednesday' = tue >= wed ? 'Tuesday' : 'Wednesday';
  const newDate = getDateForWeekdayInIsoWeek(dinner.dinner_date, winningDay);

  const existingPollIds = parseIdListJson(dinner.noon_draw_ids);
  const nextStatus = dinner.restaurant_id
    ? 'place_locked'
    : existingPollIds.length >= 2
      ? 'noon_vote'
      : 'awaiting_pick';

  await env.DB.prepare(
    `UPDATE dinners
     SET day_of_week = ?,
         dinner_date = ?,
         week_key = ?,
         status = ?,
         night_locked_at = COALESCE(night_locked_at, datetime('now')),
         updated_at = datetime('now')
     WHERE id = ?`,
  )
    .bind(winningDay, newDate, isoWeekKey(newDate), nextStatus, dinnerId)
    .run();

  const updated = await env.DB.prepare('SELECT * FROM dinners WHERE id = ?').bind(dinnerId).first<DinnerRow>();
  let lockedPlace: RestaurantRow | null = null;
  if (updated) {
    if (updated.restaurant_id) {
      lockedPlace = await env.DB.prepare('SELECT * FROM restaurants WHERE id = ?')
        .bind(updated.restaurant_id)
        .first<RestaurantRow>();
    }
    const calNote = lockedPlace
      ? `Night vote locked (${winningDay} ${newDate}); place picked in advance by ${updated.host_label}.`
      : `Night vote locked (${winningDay} ${newDate}).`;
    await syncCalendarAndPersistEventId(env, updated, lockedPlace, {
      note: calNote,
      createIfMissing: true,
    });
  }

  const timeLabel = formatTime12h(updated?.start_time || '18:30');
  const pushBody = lockedPlace
    ? `${updated?.host_label} picked ${lockedPlace.name} · ${winningDay} ${timeLabel}`
    : nextStatus === 'noon_vote'
      ? `Vote on ${updated?.host_label}'s place poll for ${winningDay} ${timeLabel}`
      : `Waiting on ${updated?.host_label} to pick by noon on ${winningDay}`;

  await sendWebPushToSubscribers(
    env,
    {
      title: `Night locked: ${winningDay}`,
      body: pushBody,
      tag: `night-lock-${dinnerId}`,
      url: lockedPlace ? buildDirectionsUrl(lockedPlace) : env.APP_URL,
      dinnerId,
    },
    'notify_night_vote',
  );

  return env.DB.prepare('SELECT * FROM dinners WHERE id = ?').bind(dinnerId).first<DinnerRow>();
}

export async function lockPlace(
  env: Env,
  dinnerId: number,
  restaurantId: number,
  chosenVia: 'picker' | 'noon_draw' | 'host_poll',
  voteSummary = '',
  dayChoice?: WeekdayName,
  options?: { keepNightVote?: boolean },
): Promise<{ dinner: DinnerRow; restaurant: RestaurantRow; calendar: { synced: boolean; reason?: string } }> {
  const existing = await env.DB.prepare('SELECT * FROM dinners WHERE id = ?').bind(dinnerId).first<DinnerRow>();
  if (!existing) throw new Error('Dinner not found');
  if (existing.status === 'cancelled') throw new Error('This night has been cancelled');

  const restaurant = await env.DB.prepare('SELECT * FROM restaurants WHERE id = ?')
    .bind(restaurantId)
    .first<RestaurantRow>();
  if (!restaurant) throw new Error('Restaurant not found');
  if (Number(restaurant.is_closed) === 1) {
    throw new Error(`${restaurant.name} is marked permanently closed and cannot be picked.`);
  }

  const nightNotLockedYet =
    !existing.night_locked_at && (existing.status === 'scheduled' || existing.status === 'night_poll');
  const shouldKeepNightVote =
    nightNotLockedYet && (options?.keepNightVote === true || (options?.keepNightVote === undefined && !dayChoice));

  if (shouldKeepNightVote) {
    if (chosenVia === 'picker') {
      await env.DB.prepare(
        `UPDATE dinners
         SET restaurant_id = ?,
             raw_location = ?,
             chosen_via = ?,
             noon_draw_ids = NULL,
             noon_draw_opened_at = NULL,
             place_locked_at = datetime('now'),
             updated_at = datetime('now')
         WHERE id = ?`,
      )
        .bind(restaurant.id, restaurant.address || restaurant.name, chosenVia, dinnerId)
        .run();
      await env.DB.prepare('DELETE FROM noon_votes WHERE dinner_id = ?').bind(dinnerId).run();
    } else {
      await env.DB.prepare(
        `UPDATE dinners
         SET restaurant_id = ?,
             raw_location = ?,
             chosen_via = ?,
             place_locked_at = datetime('now'),
             updated_at = datetime('now')
         WHERE id = ?`,
      )
        .bind(restaurant.id, restaurant.address || restaurant.name, chosenVia, dinnerId)
        .run();
    }

    await syncRatingsForDinnerPlace(env.DB, dinnerId, restaurant.id, existing.restaurant_id);

    const updatedRestaurant = (await env.DB.prepare('SELECT * FROM restaurants WHERE id = ?')
      .bind(restaurant.id)
      .first<RestaurantRow>())!;
    const updated = (await env.DB.prepare('SELECT * FROM dinners WHERE id = ?').bind(dinnerId).first<DinnerRow>())!;

    const cal = await syncCalendarAndPersistEventId(env, updated, updatedRestaurant, {
      note: `Picked in advance by ${updated.host_label} for ${updated.day_of_week} ${updated.dinner_date} (Tue/Wed vote stays open).`,
      createIfMissing: true,
    });

    const isFuture = await isFutureDinner(env.DB, updated, env.CLUB_TIMEZONE);
    const dateLabel = formatShortDate(updated.dinner_date);
    const dayDateLabel = `${updated.day_of_week}, ${dateLabel}`;

    const pushTitle = isFuture
      ? `${updated.host_label} picked ${updatedRestaurant.name} (${dateLabel})`
      : `${updated.host_label} picked ${updatedRestaurant.name}`;
    const pushBody = isFuture
      ? `Spot set in advance for ${dayDateLabel}! Tue/Wed night vote stays open.`
      : 'Spot is set! Vote Tuesday or Wednesday before Tuesday noon.';

    await sendWebPushToSubscribers(
      env,
      {
        title: pushTitle,
        body: pushBody,
        tag: `place-pick-${dinnerId}`,
        url: env.APP_URL,
        dinnerId,
      },
      'notify_place',
    );

    return { dinner: updated, restaurant: updatedRestaurant, calendar: { synced: cal.synced, reason: cal.reason } };
  }

  const targetDay = resolveTargetWeekday(existing.day_of_week, dayChoice);
  const newDate = getDateForWeekdayInIsoWeek(existing.dinner_date, targetDay);
  const newWeekKey = isoWeekKey(newDate);
  const wasEarlyAdvanceLock = existing.status === 'scheduled' || existing.status === 'night_poll';

  if (chosenVia === 'picker') {
    await env.DB.prepare(
      `UPDATE dinners
       SET restaurant_id = ?,
           raw_location = ?,
           day_of_week = ?,
           dinner_date = ?,
           week_key = ?,
           status = 'place_locked',
           chosen_via = ?,
           noon_draw_ids = NULL,
           noon_draw_opened_at = NULL,
           night_locked_at = COALESCE(night_locked_at, datetime('now')),
           place_locked_at = datetime('now'),
           updated_at = datetime('now')
       WHERE id = ?`,
    )
      .bind(restaurant.id, restaurant.address || restaurant.name, targetDay, newDate, newWeekKey, chosenVia, dinnerId)
      .run();
    await env.DB.prepare('DELETE FROM noon_votes WHERE dinner_id = ?').bind(dinnerId).run();
  } else {
    await env.DB.prepare(
      `UPDATE dinners
       SET restaurant_id = ?,
           raw_location = ?,
           day_of_week = ?,
           dinner_date = ?,
           week_key = ?,
           status = 'place_locked',
           chosen_via = ?,
           night_locked_at = COALESCE(night_locked_at, datetime('now')),
           place_locked_at = datetime('now'),
           updated_at = datetime('now')
       WHERE id = ?`,
    )
      .bind(restaurant.id, restaurant.address || restaurant.name, targetDay, newDate, newWeekKey, chosenVia, dinnerId)
      .run();
  }

  await syncRatingsForDinnerPlace(env.DB, dinnerId, restaurant.id, existing.restaurant_id);

  const updatedRestaurant = (await env.DB.prepare('SELECT * FROM restaurants WHERE id = ?')
    .bind(restaurant.id)
    .first<RestaurantRow>())!;
  const updated = (await env.DB.prepare('SELECT * FROM dinners WHERE id = ?').bind(dinnerId).first<DinnerRow>())!;
  const note =
    voteSummary ||
    (chosenVia === 'noon_draw'
      ? `Locked by 4:00 PM noon-rule vote (${updated.day_of_week} ${updated.dinner_date}).`
      : chosenVia === 'host_poll'
        ? `Picked via ${updated.host_label}'s poll for ${updated.day_of_week} ${updated.dinner_date}.`
        : `Picked in advance by ${updated.host_label} for ${updated.day_of_week} ${updated.dinner_date} (no vote).`);

  const cal = await syncCalendarAndPersistEventId(env, updated, updatedRestaurant, {
    note,
    createIfMissing: true,
  });

  const mapsUrl = buildDirectionsUrl(updatedRestaurant);
  const viaText =
    chosenVia === 'noon_draw'
      ? 'Noon draw result'
      : chosenVia === 'host_poll'
        ? `Picked via ${updated.host_label}'s poll`
        : `Picked by ${updated.host_label}`;

  const isFuture = await isFutureDinner(env.DB, updated, env.CLUB_TIMEZONE);
  const dateLabel = formatShortDate(updated.dinner_date);
  const dayDateLabel = `${updated.day_of_week}, ${dateLabel}`;

  const pushTitle = isFuture
    ? `Place locked: ${updatedRestaurant.name} (${dateLabel})`
    : `Place locked: ${updatedRestaurant.name}`;

  const timeLabel = formatTime12h(updated.start_time || '18:30');
  const pushBody = isFuture
    ? `${updated.host_label} locked ${updatedRestaurant.name} in advance for ${dayDateLabel} · ${timeLabel} — no vote needed`
    : wasEarlyAdvanceLock
      ? `${updated.host_label} picked ${updatedRestaurant.name} for ${updated.day_of_week} (${dateLabel}) · ${timeLabel} — no vote needed`
      : `${updated.day_of_week} ${timeLabel} · ${viaText}`;

  await sendWebPushToSubscribers(
    env,
    {
      title: pushTitle,
      body: pushBody,
      tag: `place-lock-${dinnerId}`,
      url: mapsUrl,
      actions: [
        { action: 'directions', title: 'Directions' },
        { action: 'late', title: 'Running late' },
      ],
      dinnerId,
    },
    'notify_place',
  );

  return { dinner: updated, restaurant: updatedRestaurant, calendar: { synced: cal.synced, reason: cal.reason } };
}

export async function createPlacePoll(
  env: Env,
  dinnerId: number,
  restaurantIds: number[],
  options?: { keepNightVote?: boolean; dayChoice?: WeekdayName },
): Promise<{ dinner: DinnerRow; candidates: RestaurantRow[] }> {
  const existing = await env.DB.prepare('SELECT * FROM dinners WHERE id = ?').bind(dinnerId).first<DinnerRow>();
  if (!existing) throw new Error('Dinner not found');
  if (existing.status === 'cancelled') throw new Error('This night has been cancelled');
  if (existing.status === 'completed') throw new Error('Completed dinner cannot open a poll');

  const seen = new Set<number>();
  const uniqueIds: number[] = [];
  for (const rawId of restaurantIds) {
    const id = Number(rawId);
    if (Number.isInteger(id) && id > 0 && !seen.has(id)) {
      seen.add(id);
      uniqueIds.push(id);
    }
  }
  if (uniqueIds.length < 2 || uniqueIds.length > 6) {
    throw new Error('Select between 2 and 6 places for a poll');
  }

  const rows = (
    await env.DB.prepare(
      `SELECT r.*,
              (SELECT COUNT(*) FROM ratings rt WHERE rt.restaurant_id = r.id) AS rating_count
       FROM restaurants r
       WHERE r.id IN (${uniqueIds.map(() => '?').join(',')})`,
    )
      .bind(...uniqueIds)
      .all<RestaurantRow>()
  ).results ?? [];

  const byId = new Map(rows.map((r) => [Number(r.id), r]));
  const candidates = uniqueIds.map((id) => byId.get(id)).filter((r): r is RestaurantRow => Boolean(r));
  if (candidates.length < 2) {
    throw new Error('Select at least 2 valid restaurants');
  }
  const closedCandidates = candidates.filter((c) => Number(c.is_closed) === 1);
  if (closedCandidates.length > 0) {
    throw new Error(`Cannot include closed restaurant in poll: ${closedCandidates.map((c) => c.name).join(', ')}`);
  }

  const candIds = candidates.map((c) => Number(c.id));
  const drawIdsJson = JSON.stringify(candIds);

  const nightNotLockedYet =
    !existing.night_locked_at && (existing.status === 'scheduled' || existing.status === 'night_poll');
  const shouldKeepNightVote = nightNotLockedYet && options?.keepNightVote !== false;

  if (shouldKeepNightVote) {
    await env.DB.prepare(
      `UPDATE dinners
       SET restaurant_id = NULL,
           raw_location = '',
           place_locked_at = NULL,
           chosen_via = 'host_poll',
           noon_draw_ids = ?,
           noon_draw_opened_at = COALESCE(noon_draw_opened_at, datetime('now')),
           updated_at = datetime('now')
       WHERE id = ?`,
    )
      .bind(drawIdsJson, dinnerId)
      .run();
  } else {
    const targetDay = resolveTargetWeekday(existing.day_of_week, options?.dayChoice);
    const newDate = getDateForWeekdayInIsoWeek(existing.dinner_date, targetDay);
    await env.DB.prepare(
      `UPDATE dinners
       SET restaurant_id = NULL,
           raw_location = '',
           place_locked_at = NULL,
           day_of_week = ?,
           dinner_date = ?,
           week_key = ?,
           status = 'noon_vote',
           chosen_via = 'host_poll',
           noon_draw_ids = ?,
           noon_draw_opened_at = COALESCE(noon_draw_opened_at, datetime('now')),
           night_locked_at = COALESCE(night_locked_at, datetime('now')),
           updated_at = datetime('now')
       WHERE id = ?`,
    )
      .bind(targetDay, newDate, isoWeekKey(newDate), drawIdsJson, dinnerId)
      .run();
  }

  await env.DB.prepare('UPDATE meal_photos SET restaurant_id = NULL WHERE dinner_id = ?').bind(dinnerId).run();

  await env.DB.prepare(
    `DELETE FROM noon_votes WHERE dinner_id = ? AND restaurant_id NOT IN (${candIds.map(() => '?').join(',')})`,
  )
    .bind(dinnerId, ...candIds)
    .run();

  const updated = (await env.DB.prepare('SELECT * FROM dinners WHERE id = ?').bind(dinnerId).first<DinnerRow>())!;
  if (existing.restaurant_id || existing.dinner_date !== updated.dinner_date || updated.gcal_event_id) {
    await syncCalendarAndPersistEventId(env, updated, null, {
      note: `${updated.host_label} opened a place poll (${candidates.map((c) => c.name).join(', ')}).`,
      createIfMissing: false,
    });
  }
  const isFuture = await isFutureDinner(env.DB, updated, env.CLUB_TIMEZONE);
  const dateLabel = formatShortDate(updated.dinner_date);
  const dayDateLabel = `${updated.day_of_week}, ${dateLabel}`;

  const pushTitle = isFuture
    ? `${updated.host_label} opened a place poll (${dateLabel})`
    : `${updated.host_label} opened a place poll`;

  const pushBody = isFuture
    ? `${candidates.map((c) => c.name).join(', ')}${shouldKeepNightVote ? ` · Vote in advance for ${dayDateLabel}` : ` · For ${dayDateLabel} (no night vote)`}`
    : `${candidates.map((c) => c.name).join(', ')}${shouldKeepNightVote ? ' · Vote on place & Tue/Wed' : ` · For ${updated.day_of_week}`}`;

  await sendWebPushToSubscribers(
    env,
    {
      title: pushTitle,
      body: pushBody,
      tag: `host-poll-${dinnerId}`,
      url: env.APP_URL,
      dinnerId,
    },
    'notify_place',
  );

  return { dinner: updated, candidates };
}

export async function openNoonDraw(env: Env, dinnerId: number): Promise<{ dinner: DinnerRow; candidates: RestaurantRow[] }> {
  const dinner = await env.DB.prepare('SELECT * FROM dinners WHERE id = ?').bind(dinnerId).first<DinnerRow>();
  if (!dinner) throw new Error('Dinner not found');
  if (dinner.status === 'cancelled') throw new Error('This night has been cancelled');

  const candidates = await drawFourRandomPlaces(env.DB, dinner.dinner_date);
  const drawIds = JSON.stringify(candidates.map((c) => c.id));

  await env.DB.prepare(
    `UPDATE dinners
     SET status = 'noon_vote',
         chosen_via = 'noon_draw',
         noon_draw_ids = ?,
         noon_draw_opened_at = datetime('now'),
         updated_at = datetime('now')
     WHERE id = ?`,
  )
    .bind(drawIds, dinnerId)
    .run();

  const updated = (await env.DB.prepare('SELECT * FROM dinners WHERE id = ?').bind(dinnerId).first<DinnerRow>())!;
  await sendWebPushToSubscribers(
    env,
    {
      title: `${dinner.host_label} didn't pick — vote on 4 places`,
      body: `${candidates.map((c) => c.name).join(', ')} · Closes 4:00 PM`,
      tag: `noon-draw-${dinnerId}`,
      url: env.APP_URL,
      dinnerId,
    },
    'notify_place',
  );

  return { dinner: updated, candidates };
}

export async function castNoonVote(
  db: D1Database,
  dinnerId: number,
  userSlug: string,
  restaurantId: number,
): Promise<Array<{ restaurant_id: number; count: number }>> {
  const dinner = await db.prepare('SELECT * FROM dinners WHERE id = ?').bind(dinnerId).first<DinnerRow>();
  if (!dinner || dinner.status === 'completed' || dinner.status === 'cancelled' || dinner.status === 'place_locked' || dinner.restaurant_id) {
    throw new Error('Place poll is not open');
  }

  const drawIds = parseIdListJson(dinner.noon_draw_ids);
  if (drawIds.length === 0) throw new Error('Place poll is not open');
  if (!drawIds.includes(restaurantId)) throw new Error('Restaurant is not in this week’s poll');

  await db
    .prepare(
      `INSERT INTO noon_votes (dinner_id, user_slug, restaurant_id, voted_at)
       VALUES (?, ?, ?, datetime('now'))
       ON CONFLICT(dinner_id, user_slug)
       DO UPDATE SET restaurant_id = excluded.restaurant_id, voted_at = datetime('now')`,
    )
    .bind(dinnerId, userSlug, restaurantId)
    .run();

  const tallies = await db
    .prepare('SELECT restaurant_id, COUNT(*) AS count FROM noon_votes WHERE dinner_id = ? GROUP BY restaurant_id')
    .bind(dinnerId)
    .all<{ restaurant_id: number; count: number }>();

  return (tallies.results ?? []).map((r) => ({ restaurant_id: Number(r.restaurant_id), count: Number(r.count) }));
}

export async function closeNoonVote(env: Env, dinnerId: number) {
  const dinner = await env.DB.prepare('SELECT * FROM dinners WHERE id = ?').bind(dinnerId).first<DinnerRow>();
  if (!dinner) throw new Error('Dinner not found');
  if (dinner.status === 'cancelled') throw new Error('This night has been cancelled');

  const drawIds = parseIdListJson(dinner.noon_draw_ids);
  if (drawIds.length === 0) throw new Error('No candidates drawn for poll');

  const tallies = await env.DB.prepare(
    'SELECT restaurant_id, COUNT(*) AS count FROM noon_votes WHERE dinner_id = ? GROUP BY restaurant_id',
  )
    .bind(dinnerId)
    .all<{ restaurant_id: number; count: number }>();

  const scoreMap = new Map<number, number>(drawIds.map((id) => [id, 0]));
  for (const row of tallies.results ?? []) {
    if (scoreMap.has(Number(row.restaurant_id))) {
      scoreMap.set(Number(row.restaurant_id), Number(row.count));
    }
  }

  const maxVotes = Math.max(...scoreMap.values());
  const tiedTop = [...scoreMap.entries()].filter(([, cnt]) => cnt === maxVotes).map(([id]) => id);
  const winnerId = tiedTop[pickRandomIndex(tiedTop.length)];

  const isHostPoll = dinner.chosen_via === 'host_poll';
  const label = isHostPoll ? 'Place poll' : 'Noon vote';
  const summary =
    tiedTop.length > 1
      ? `${label} tied (${maxVotes} votes each); random tiebreak selected winner.`
      : `${label} won with ${maxVotes} vote(s).`;

  const keepNightVote = !dinner.night_locked_at && (dinner.status === 'night_poll' || dinner.status === 'scheduled');
  return lockPlace(env, dinnerId, winnerId, isHostPoll ? 'host_poll' : 'noon_draw', summary, undefined, {
    keepNightVote,
  });
}

export async function completeDinner(db: D1Database, dinnerId: number): Promise<void> {
  const dinner = await db.prepare('SELECT * FROM dinners WHERE id = ?').bind(dinnerId).first<DinnerRow>();
  if (!dinner || dinner.status === 'completed') return;

  await db
    .prepare(
      `UPDATE dinners
       SET status = 'completed',
           completed_at = datetime('now'),
           updated_at = datetime('now')
       WHERE id = ?`,
    )
    .bind(dinnerId)
    .run();

  if (dinner.restaurant_id) {
    await db
      .prepare(
        `UPDATE restaurants
         SET visit_count = visit_count + 1,
             last_visited = CASE
               WHEN last_visited IS NULL OR last_visited < ? THEN ?
               ELSE last_visited
             END
         WHERE id = ?`,
      )
      .bind(dinner.dinner_date, dinner.dinner_date, dinner.restaurant_id)
      .run();
  }
}

export function pickNextRotationHost(
  rotation: UserRow[],
  recentHostSlugsDesc: Array<string | null | undefined>,
): UserRow {
  if (rotation.length === 0) {
    throw new Error('At least one crew member must be in the rotation');
  }
  if (rotation.length === 1) {
    return rotation[0];
  }
  const recentWindow = new Set(
    recentHostSlugsDesc.slice(0, rotation.length - 1).filter((s): s is string => Boolean(s)),
  );
  const lastIdx = rotation.findIndex((u) => u.slug === recentHostSlugsDesc[0]);
  for (let step = 1; step <= rotation.length; step++) {
    const idx = (lastIdx >= 0 ? lastIdx + step : step - 1) % rotation.length;
    const cand = rotation[idx];
    if (!recentWindow.has(cand.slug)) {
      return cand;
    }
  }
  return rotation[(lastIdx >= 0 ? lastIdx + 1 : 0) % rotation.length];
}

export async function ensureNextScheduledDinner(db: D1Database): Promise<void> {
  const latestDateRow = await db
    .prepare('SELECT dinner_date FROM dinners ORDER BY dinner_date DESC LIMIT 1')
    .first<{ dinner_date: string }>();
  const activeRot = await db
    .prepare('SELECT * FROM users WHERE is_rotation = 1 ORDER BY rotation_order ASC, id ASC')
    .all<UserRow>();
  const rotation = activeRot.results ?? [];
  if (!latestDateRow || rotation.length === 0) return;

  const targetScheduled = Math.max(3, rotation.length);
  const upcomingCountRow = await db
    .prepare("SELECT COUNT(*) AS cnt FROM dinners WHERE is_historical = 0 AND status NOT IN ('completed', 'cancelled')")
    .first<{ cnt: number }>();
  if (Number(upcomingCountRow?.cnt ?? 0) >= targetScheduled) return;

  const recentHostRows = (
    await db
      .prepare("SELECT host_slug FROM dinners WHERE status != 'cancelled' ORDER BY dinner_date DESC LIMIT ?")
      .bind(Math.max(1, rotation.length))
      .all<{ host_slug: string | null }>()
  ).results ?? [];

  const latestTuesday = getDateForWeekdayInIsoWeek(latestDateRow.dinner_date, 'Tuesday');
  const nextDate = addDaysToIsoDate(latestTuesday, 7);
  const nextHost = pickNextRotationHost(
    rotation,
    recentHostRows.map((r) => r.host_slug),
  );

  await db
    .prepare(
      `INSERT OR IGNORE INTO dinners
       (week_key, dinner_date, start_time, day_of_week, host_slug, host_label, raw_summary, status, chosen_via, is_historical)
       VALUES (?, ?, '18:30', 'Tuesday', ?, ?, ?, 'scheduled', 'pending', 0)`,
    )
    .bind(isoWeekKey(nextDate), nextDate, nextHost.slug, nextHost.name, `Man Night @ ${nextHost.name}'s`)
    .run();
}

export async function ensureRotationHorizon(db: D1Database, minScheduled?: number): Promise<void> {
  const rotCountRow = await db
    .prepare('SELECT COUNT(*) AS cnt FROM users WHERE is_rotation = 1')
    .first<{ cnt: number }>();
  const rotLen = Number(rotCountRow?.cnt ?? 0);
  if (rotLen <= 0) return;
  const target = Math.min(12, Math.max(minScheduled ?? 3, rotLen));
  for (let i = 0; i < target; i++) {
    const countRow = await db
      .prepare("SELECT COUNT(*) AS cnt FROM dinners WHERE is_historical = 0 AND status NOT IN ('completed', 'cancelled')")
      .first<{ cnt: number }>();
    if (Number(countRow?.cnt ?? 0) >= target) break;
    await ensureNextScheduledDinner(db);
  }
}

const RESTORABLE_STATUSES = new Set<DinnerStatus>([
  'scheduled',
  'night_poll',
  'awaiting_pick',
  'noon_vote',
  'place_locked',
]);

async function updateDinnerHost(
  db: D1Database,
  dinner: Pick<DinnerRow, 'id' | 'raw_summary'>,
  hostSlug: string | null,
  hostLabel: string,
): Promise<void> {
  const updatedSummary =
    dinner.raw_summary.startsWith('Man Night @ ') ? `Man Night @ ${hostLabel}'s` : dinner.raw_summary;
  await db
    .prepare("UPDATE dinners SET host_slug = ?, host_label = ?, raw_summary = ?, updated_at = datetime('now') WHERE id = ?")
    .bind(hostSlug, hostLabel, updatedSummary, dinner.id)
    .run();
}

export async function cancelNight(
  env: Env,
  dinnerId: number,
  actor: Pick<UserRow, 'slug' | 'name'>,
  reason?: string,
): Promise<{
  dinner: DinnerRow;
  calendar: { synced: boolean; reason?: string };
  push: { sent: number; failed: number; removed: number };
}> {
  const dinner = await env.DB.prepare('SELECT * FROM dinners WHERE id = ?').bind(dinnerId).first<DinnerRow>();
  if (!dinner) throw new Error('Dinner not found');
  if (dinner.is_historical === 1) throw new Error('Historical dinners cannot be cancelled');
  if (dinner.status === 'completed') throw new Error('Completed dinner cannot be cancelled');
  if (dinner.status === 'cancelled') throw new Error('This night is already cancelled');

  const cleanReason = typeof reason === 'string' ? reason.trim().slice(0, 200) : '';

  const futureDinners =
    (
      await env.DB.prepare(
        `SELECT * FROM dinners
         WHERE is_historical = 0
           AND status NOT IN ('completed', 'cancelled')
           AND dinner_date > ?
         ORDER BY dinner_date ASC`,
      )
        .bind(dinner.dinner_date)
        .all<DinnerRow>()
    ).results ?? [];

  const latestDateRow = await env.DB.prepare('SELECT dinner_date FROM dinners ORDER BY dinner_date DESC LIMIT 1')
    .first<{ dinner_date: string }>();
  const bumpedHost = futureDinners.length > 0 ? futureDinners[futureDinners.length - 1] : dinner;

  await env.DB.prepare(
    `UPDATE dinners
     SET status = 'cancelled',
         cancelled_prev_status = ?,
         cancelled_at = datetime('now'),
         cancelled_by = ?,
         cancel_reason = ?,
         cancelled_archived_at = NULL,
         updated_at = datetime('now')
     WHERE id = ?`,
  )
    .bind(dinner.status, actor.slug, cleanReason, dinnerId)
    .run();

  // Keep rotation order intact: shift future hosts forward 1 week so this host picks next week
  for (let i = 0; i < futureDinners.length; i++) {
    const target = futureDinners[i];
    const source = i === 0 ? dinner : futureDinners[i - 1];
    await updateDinnerHost(env.DB, target, source.host_slug, source.host_label);
  }

  // Materialize a spillover week for the host bumped off the end so nobody gets dropped
  if (latestDateRow?.dinner_date && bumpedHost?.host_label) {
    const latestTuesday = getDateForWeekdayInIsoWeek(latestDateRow.dinner_date, 'Tuesday');
    const spilloverDate = addDaysToIsoDate(latestTuesday, 7);
    await env.DB.prepare(
      `INSERT OR IGNORE INTO dinners
       (week_key, dinner_date, start_time, day_of_week, host_slug, host_label, raw_summary, status, chosen_via, is_historical)
       VALUES (?, ?, '18:30', 'Tuesday', ?, ?, ?, 'scheduled', 'pending', 0)`,
    )
      .bind(
        isoWeekKey(spilloverDate),
        spilloverDate,
        bumpedHost.host_slug,
        bumpedHost.host_label,
        `Man Night @ ${bumpedHost.host_label}'s`,
      )
      .run();
  }

  await ensureNextScheduledDinner(env.DB);

  const updated = (await env.DB.prepare('SELECT * FROM dinners WHERE id = ?').bind(dinnerId).first<DinnerRow>())!;
  const cal = await syncCalendarAndPersistEventId(env, updated, null, {
    cancelledByName: actor.name,
    cancelReason: cleanReason,
    createIfMissing: false,
  });

  for (const future of futureDinners) {
    const refreshed = await env.DB.prepare('SELECT * FROM dinners WHERE id = ?').bind(future.id).first<DinnerRow>();
    if (!refreshed) continue;
    const futurePlace = refreshed.restaurant_id
      ? await env.DB.prepare('SELECT * FROM restaurants WHERE id = ?').bind(refreshed.restaurant_id).first<RestaurantRow>()
      : null;
    await syncCalendarAndPersistEventId(env, refreshed, futurePlace, { createIfMissing: false });
  }

  const dateLabel = formatShortDate(updated.dinner_date);
  const dayDateLabel = `${updated.day_of_week}, ${dateLabel}`;
  const reasonText = cleanReason ? `: "${cleanReason}"` : '';
  const push = await sendWebPushToSubscribers(
    env,
    {
      title: `Man Night cancelled (${dayDateLabel})`,
      body: `${actor.name} cancelled ${updated.host_label}'s night${reasonText}. ${updated.host_label}'s turn moves to next week.`,
      tag: `night-cancel-${dinnerId}`,
      url: env.APP_URL,
      dinnerId,
    },
    'all',
  );

  return {
    dinner: updated,
    calendar: { synced: cal.synced, reason: cal.reason },
    push,
  };
}

export async function restoreNight(
  env: Env,
  dinnerId: number,
  actor: Pick<UserRow, 'slug' | 'name'>,
): Promise<{
  dinner: DinnerRow;
  calendar: { synced: boolean; reason?: string };
  push: { sent: number; failed: number; removed: number };
}> {
  const dinner = await env.DB.prepare('SELECT * FROM dinners WHERE id = ?').bind(dinnerId).first<DinnerRow>();
  if (!dinner) throw new Error('Dinner not found');
  if (dinner.status !== 'cancelled') throw new Error('This night is not cancelled');

  const prev = dinner.cancelled_prev_status as DinnerStatus | null | undefined;
  const restoredStatus: DinnerStatus = prev && RESTORABLE_STATUSES.has(prev) ? prev : 'scheduled';

  const futureDinners =
    (
      await env.DB.prepare(
        `SELECT * FROM dinners
         WHERE is_historical = 0
           AND status NOT IN ('completed', 'cancelled')
           AND dinner_date > ?
         ORDER BY dinner_date ASC`,
      )
        .bind(dinner.dinner_date)
        .all<DinnerRow>()
    ).results ?? [];

  const rotUsers =
    (await env.DB.prepare('SELECT * FROM users WHERE is_rotation = 1 ORDER BY rotation_order ASC, id ASC').all<UserRow>())
      .results ?? [];

  const priorHosts =
    rotUsers.length > 0
      ? ((
          await env.DB.prepare(
            `SELECT host_slug FROM dinners
             WHERE status != 'cancelled' AND dinner_date < ?
             ORDER BY dinner_date DESC LIMIT ?`,
          )
            .bind(dinner.dinner_date, Math.max(1, rotUsers.length))
            .all<{ host_slug: string | null }>()
        ).results ?? [])
      : [];

  // Shift future hosts back 1 week so the restored dinner takes its original slot
  for (let i = 0; i < futureDinners.length; i++) {
    const target = futureDinners[i];
    if (i + 1 < futureDinners.length) {
      const nextSource = futureDinners[i + 1];
      await updateDinnerHost(env.DB, target, nextSource.host_slug, nextSource.host_label);
    } else if (rotUsers.length > 0) {
      const shiftedFutureHostsDesc = [
        ...futureDinners
          .slice(1)
          .map((f) => f.host_slug)
          .reverse(),
        dinner.host_slug,
        ...priorHosts.map((r) => r.host_slug),
      ];
      const nextUser = pickNextRotationHost(rotUsers, shiftedFutureHostsDesc);
      await updateDinnerHost(env.DB, target, nextUser.slug, nextUser.name);
    }
  }

  await env.DB.prepare(
    `UPDATE dinners
     SET status = ?,
         cancelled_at = NULL,
         cancelled_by = NULL,
         cancel_reason = '',
         cancelled_prev_status = NULL,
         cancelled_archived_at = NULL,
         updated_at = datetime('now')
     WHERE id = ?`,
  )
    .bind(restoredStatus, dinnerId)
    .run();

  const updated = (await env.DB.prepare('SELECT * FROM dinners WHERE id = ?').bind(dinnerId).first<DinnerRow>())!;

  const restoredPlace = updated.restaurant_id
    ? await env.DB.prepare('SELECT * FROM restaurants WHERE id = ?').bind(updated.restaurant_id).first<RestaurantRow>()
    : null;
  const cal = await syncCalendarAndPersistEventId(env, updated, restoredPlace, {
    note: restoredPlace ? `Restored by ${actor.name}.` : undefined,
    createIfMissing: Boolean(restoredPlace),
  });

  for (const future of futureDinners) {
    const refreshed = await env.DB.prepare('SELECT * FROM dinners WHERE id = ?').bind(future.id).first<DinnerRow>();
    if (!refreshed) continue;
    const futurePlace = refreshed.restaurant_id
      ? await env.DB.prepare('SELECT * FROM restaurants WHERE id = ?').bind(refreshed.restaurant_id).first<RestaurantRow>()
      : null;
    await syncCalendarAndPersistEventId(env, refreshed, futurePlace, { createIfMissing: false });
  }

  const dateLabel = formatShortDate(updated.dinner_date);
  const dayDateLabel = `${updated.day_of_week}, ${dateLabel}`;
  const push = await sendWebPushToSubscribers(
    env,
    {
      title: `Man Night is back on! (${dayDateLabel})`,
      body: `${actor.name} restored ${updated.host_label}'s night for ${dayDateLabel}.`,
      tag: `night-restore-${dinnerId}`,
      url: env.APP_URL,
      dinnerId,
    },
    'all',
  );

  return {
    dinner: updated,
    calendar: { synced: cal.synced, reason: cal.reason },
    push,
  };
}

export async function updateDinnerStartTime(
  env: Env,
  dinnerId: number,
  rawStartTime: string,
  actor: Pick<UserRow, 'slug' | 'name'>,
): Promise<{
  dinner: DinnerRow;
  changed: boolean;
  calendar: { synced: boolean; reason?: string };
  push: { sent: number; failed: number; removed: number };
}> {
  const nextTime = normalizeStartTime(rawStartTime);
  const dinner = await env.DB.prepare('SELECT * FROM dinners WHERE id = ?').bind(dinnerId).first<DinnerRow>();
  if (!dinner) throw new Error('Dinner not found');
  if (dinner.is_historical === 1 || dinner.status === 'completed') {
    throw new Error('Completed dinners cannot have their time changed');
  }
  if (dinner.status === 'cancelled') {
    throw new Error('This night has been cancelled');
  }

  const tz = env.CLUB_TIMEZONE || 'America/Chicago';
  const todayStr = getCentralDateStr(new Date(), tz);
  const active = await getActiveDinner(env.DB);
  if (dinner.id !== active?.id && dinner.dinner_date < todayStr) {
    throw new Error('Only current or future dinners can have their time changed');
  }

  const prevTime = dinner.start_time || '18:30';
  if (prevTime === nextTime) {
    return {
      dinner,
      changed: false,
      calendar: { synced: false, reason: 'unchanged' },
      push: { sent: 0, failed: 0, removed: 0 },
    };
  }

  const nowMinutes = getCentralMinutesOfDay(new Date(), tz);
  const newStartMin = parseHHMMToMinutes(nextTime);
  const resetReminder = todayStr < dinner.dinner_date || (todayStr === dinner.dinner_date && nowMinutes < newStartMin - 30);
  const resetPreEvent = todayStr < dinner.dinner_date || (todayStr === dinner.dinner_date && nowMinutes < newStartMin - 5);

  await env.DB.prepare(
    `UPDATE dinners
     SET start_time = ?,
         reminder_sent_at = CASE WHEN ? = 1 THEN NULL ELSE reminder_sent_at END,
         pre_event_sent_at = CASE WHEN ? = 1 THEN NULL ELSE pre_event_sent_at END,
         updated_at = datetime('now')
     WHERE id = ?`,
  )
    .bind(nextTime, resetReminder ? 1 : 0, resetPreEvent ? 1 : 0, dinnerId)
    .run();

  const updated = (await env.DB.prepare('SELECT * FROM dinners WHERE id = ?').bind(dinnerId).first<DinnerRow>())!;
  const place = updated.restaurant_id
    ? await env.DB.prepare('SELECT * FROM restaurants WHERE id = ?').bind(updated.restaurant_id).first<RestaurantRow>()
    : null;
  const cal = await syncCalendarAndPersistEventId(env, updated, place, {
    createIfMissing: Boolean(place) || updated.status !== 'scheduled',
  });

  const dateLabel = formatShortDate(updated.dinner_date);
  const dayDateLabel = `${updated.day_of_week}, ${dateLabel}`;
  const oldLabel = formatTime12h(prevTime);
  const newLabel = formatTime12h(nextTime);

  const push = await sendWebPushToSubscribers(
    env,
    {
      title: `Man Night moved to ${newLabel} (${dateLabel})`,
      body: `${actor.name} changed ${updated.host_label}'s night (${dayDateLabel}) from ${oldLabel} to ${newLabel}.`,
      tag: `night-time-${dinnerId}`,
      url: env.APP_URL,
      dinnerId,
    },
    'all',
  );

  return {
    dinner: updated,
    changed: true,
    calendar: { synced: cal.synced, reason: cal.reason },
    push,
  };
}

export async function updateDinnerNight(
  env: Env,
  dinnerId: number,
  rawDayOfWeek: unknown,
  actor: Pick<UserRow, 'slug' | 'name'>,
): Promise<{
  dinner: DinnerRow;
  changed: boolean;
  calendar: { synced: boolean; reason?: string };
  push: { sent: number; failed: number; removed: number };
}> {
  const targetDay = normalizeWeekday(rawDayOfWeek);
  const dinner = await env.DB.prepare('SELECT * FROM dinners WHERE id = ?').bind(dinnerId).first<DinnerRow>();
  if (!dinner) throw new Error('Dinner not found');
  if (dinner.is_historical === 1 || dinner.status === 'completed') {
    throw new Error('Completed dinners cannot have their night changed');
  }
  if (dinner.status === 'cancelled') {
    throw new Error('This night has been cancelled');
  }

  const tz = env.CLUB_TIMEZONE || 'America/Chicago';
  const todayStr = getCentralDateStr(new Date(), tz);
  const active = await getActiveDinner(env.DB);
  if (dinner.id !== active?.id && dinner.dinner_date < todayStr) {
    throw new Error('Only current or future dinners can have their night changed');
  }

  const newDate = getDateForWeekdayInIsoWeek(dinner.dinner_date, targetDay);
  const newWeekKey = isoWeekKey(newDate);
  if (newDate < todayStr) {
    throw new Error('Cannot move dinner to a past date');
  }

  const wasNightOpen = !dinner.night_locked_at && (dinner.status === 'scheduled' || dinner.status === 'night_poll');
  const existingPollIds = parseIdListJson(dinner.noon_draw_ids);
  const nextStatus: DinnerStatus = wasNightOpen
    ? dinner.restaurant_id
      ? 'place_locked'
      : existingPollIds.length >= 2
        ? 'noon_vote'
        : 'awaiting_pick'
    : dinner.status;

  if (!wasNightOpen && dinner.day_of_week === targetDay && dinner.dinner_date === newDate) {
    return {
      dinner,
      changed: false,
      calendar: { synced: false, reason: 'unchanged' },
      push: { sent: 0, failed: 0, removed: 0 },
    };
  }

  const nowMinutes = getCentralMinutesOfDay(new Date(), tz);
  const startMin = parseHHMMToMinutes(dinner.start_time || '18:30');
  const resetRsvpReminder = todayStr < newDate || (todayStr === newDate && nowMinutes < 17 * 60);
  const resetReminder = todayStr < newDate || (todayStr === newDate && nowMinutes < startMin - 30);
  const resetPreEvent = todayStr < newDate || (todayStr === newDate && nowMinutes < startMin - 5);

  await env.DB.prepare(
    `UPDATE dinners
     SET day_of_week = ?,
         dinner_date = ?,
         week_key = ?,
         status = ?,
         night_locked_at = COALESCE(night_locked_at, datetime('now')),
         rsvp_reminder_sent_at = CASE WHEN ? = 1 THEN NULL ELSE rsvp_reminder_sent_at END,
         reminder_sent_at = CASE WHEN ? = 1 THEN NULL ELSE reminder_sent_at END,
         pre_event_sent_at = CASE WHEN ? = 1 THEN NULL ELSE pre_event_sent_at END,
         updated_at = datetime('now')
     WHERE id = ?`,
  )
    .bind(
      targetDay,
      newDate,
      newWeekKey,
      nextStatus,
      resetRsvpReminder ? 1 : 0,
      resetReminder ? 1 : 0,
      resetPreEvent ? 1 : 0,
      dinnerId,
    )
    .run();

  const updated = (await env.DB.prepare('SELECT * FROM dinners WHERE id = ?').bind(dinnerId).first<DinnerRow>())!;
  const place = updated.restaurant_id
    ? await env.DB.prepare('SELECT * FROM restaurants WHERE id = ?').bind(updated.restaurant_id).first<RestaurantRow>()
    : null;

  const dayChanged = dinner.day_of_week !== targetDay || dinner.dinner_date !== newDate;
  const calNote = dayChanged
    ? `Night moved from ${dinner.day_of_week} to ${targetDay} (${newDate}) by ${actor.name}.`
    : `Night locked to ${targetDay} (${newDate}) by ${actor.name}.`;

  const cal = await syncCalendarAndPersistEventId(env, updated, place, {
    note: calNote,
    createIfMissing: Boolean(place) || updated.status !== 'scheduled',
  });

  const oldDateLabel = formatShortDate(dinner.dinner_date);
  const newDateLabel = formatShortDate(updated.dinner_date);
  const timeLabel = formatTime12h(updated.start_time || '18:30');
  const placePart = place ? ` at ${place.name}` : '';

  const pushTitle = dayChanged
    ? `Man Night moved to ${targetDay} (${newDateLabel})`
    : `Night locked: ${targetDay} (${newDateLabel})`;
  const pushBody = dayChanged
    ? wasNightOpen
      ? `${actor.name} set ${updated.host_label}'s night${placePart} to ${targetDay}, ${newDateLabel} · ${timeLabel}.`
      : `${actor.name} moved ${updated.host_label}'s night${placePart} from ${dinner.day_of_week}, ${oldDateLabel} to ${targetDay}, ${newDateLabel} · ${timeLabel}.`
    : `${actor.name} locked ${updated.host_label}'s night${placePart} for ${targetDay}, ${newDateLabel} · ${timeLabel}.`;

  const push = await sendWebPushToSubscribers(
    env,
    {
      title: pushTitle,
      body: pushBody,
      tag: `night-day-${dinnerId}`,
      url: env.APP_URL,
      dinnerId,
    },
    'all',
  );

  return {
    dinner: updated,
    changed: true,
    calendar: { synced: cal.synced, reason: cal.reason },
    push,
  };
}

export async function computeDinnerHeadcount(db: D1Database, dinnerId: number) {
  const rsvpRows =
    (
      await db
        .prepare('SELECT user_slug, status, extra_guests, extra_guest_names FROM rsvps WHERE dinner_id = ?')
        .bind(dinnerId)
        .all<{ user_slug: string; status: string; extra_guests: number | null; extra_guest_names: string | null }>()
    ).results ?? [];

  const activeUsers =
    (
      await db
        .prepare("SELECT slug FROM users WHERE email NOT LIKE '%@history.local'")
        .all<{ slug: string }>()
    ).results ?? [];
  const activeSlugs = new Set(activeUsers.map((u) => u.slug));

  let goingMembers = 0;
  let lateMembers = 0;
  let outMembers = 0;
  let extraGuests = 0;
  const extraGuestNames: string[] = [];
  const answeredActive = new Set<string>();

  for (const r of rsvpRows) {
    if (activeSlugs.has(r.user_slug)) {
      answeredActive.add(r.user_slug);
    }
    if (r.status === 'in' || r.status === 'late') {
      goingMembers++;
      if (r.status === 'late') lateMembers++;
      const count = Math.max(0, Number(r.extra_guests) || 0);
      extraGuests += count;
      if (count > 0 && r.extra_guest_names && r.extra_guest_names.trim()) {
        extraGuestNames.push(r.extra_guest_names.trim());
      }
    } else if (r.status === 'out') {
      outMembers++;
    }
  }

  return {
    goingMembers,
    lateMembers,
    outMembers,
    extraGuests,
    extraGuestNames,
    totalGoing: goingMembers + extraGuests,
    activeCrewCount: activeUsers.length,
    unansweredCount: Math.max(0, activeUsers.length - answeredActive.size),
  };
}

export async function castRsvp(
  db: D1Database,
  dinnerId: number,
  userSlug: string,
  status: 'in' | 'late' | 'out' | 'clear',
  etaMinutes: number | null,
  note?: string,
  recordedBy?: string,
  extraGuests?: number,
  extraGuestNames?: string,
) {
  const dinner = await db.prepare('SELECT * FROM dinners WHERE id = ?').bind(dinnerId).first<DinnerRow>();
  if (!dinner) throw new Error('Dinner not found');
  if (dinner.is_historical === 1) {
    throw new Error('Attendance and sellout tracking started with the app and cannot be modified on pre-app historical dinners');
  }
  if (dinner.status === 'cancelled') {
    throw new Error('This night has been cancelled');
  }
  if (dinner.status === 'scheduled') {
    const active = await getActiveDinner(db);
    if (dinner.id !== active?.id) {
      throw new Error('Cannot log attendance or sellouts for future scheduled weeks yet');
    }
  }

  const targetUser = await db
    .prepare("SELECT slug FROM users WHERE slug = ? AND email NOT LIKE '%@history.local'")
    .bind(userSlug)
    .first<{ slug: string }>();
  if (!targetUser) throw new Error('Unknown club member');

  const actor = recordedBy || userSlug;

  if (status === 'clear') {
    await db.prepare('DELETE FROM rsvps WHERE dinner_id = ? AND user_slug = ?').bind(dinnerId, userSlug).run();
    return computeDinnerHeadcount(db, dinnerId);
  }

  if (status === 'out') {
    const hasNote = typeof note === 'string';
    const cleanNote = hasNote ? note.trim().slice(0, 140) : '';
    await db
      .prepare(
        `INSERT INTO rsvps (dinner_id, user_slug, status, eta_minutes, extra_guests, extra_guest_names, note, recorded_by, updated_at)
         VALUES (?, ?, 'out', NULL, 0, '', ?, ?, datetime('now'))
         ON CONFLICT(dinner_id, user_slug)
         DO UPDATE SET
           status = 'out',
           eta_minutes = NULL,
           extra_guests = 0,
           extra_guest_names = '',
           note = CASE WHEN ? = 1 THEN excluded.note ELSE CASE WHEN rsvps.status = 'out' THEN rsvps.note ELSE '' END END,
           recorded_by = excluded.recorded_by,
           updated_at = datetime('now')`,
      )
      .bind(dinnerId, userSlug, cleanNote, actor, hasNote ? 1 : 0)
      .run();
    return computeDinnerHeadcount(db, dinnerId);
  }

  const hasNote = typeof note === 'string';
  const cleanNote = hasNote ? note.trim().slice(0, 140) : '';
  const hasEta = typeof etaMinutes === 'number' && Number.isFinite(etaMinutes);
  const eta = status === 'late' ? (hasEta ? etaMinutes : 15) : null;
  const hasExtra = typeof extraGuests === 'number' && Number.isFinite(extraGuests);
  const cleanExtra = hasExtra ? Math.max(0, Math.min(20, Math.trunc(extraGuests))) : 0;
  const hasExtraNames = typeof extraGuestNames === 'string';
  const cleanExtraNames = hasExtraNames ? extraGuestNames.trim().slice(0, 200) : '';

  await db
    .prepare(
      `INSERT INTO rsvps (dinner_id, user_slug, status, eta_minutes, extra_guests, extra_guest_names, note, recorded_by, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(dinner_id, user_slug)
       DO UPDATE SET
         status = excluded.status,
         eta_minutes = CASE WHEN excluded.status = 'late' THEN CASE WHEN ? = 1 THEN excluded.eta_minutes ELSE COALESCE(rsvps.eta_minutes, 15) END ELSE NULL END,
         extra_guests = CASE WHEN ? = 1 THEN excluded.extra_guests ELSE CASE WHEN rsvps.status = 'out' THEN 0 ELSE rsvps.extra_guests END END,
         extra_guest_names = CASE
           WHEN ? = 1 AND excluded.extra_guests = 0 THEN ''
           WHEN ? = 1 THEN excluded.extra_guest_names
           ELSE CASE WHEN rsvps.status = 'out' THEN '' ELSE rsvps.extra_guest_names END
         END,
         note = CASE WHEN ? = 1 THEN excluded.note ELSE rsvps.note END,
         recorded_by = excluded.recorded_by,
         updated_at = datetime('now')`,
    )
    .bind(
      dinnerId,
      userSlug,
      status,
      eta,
      cleanExtra,
      cleanExtra > 0 ? cleanExtraNames : '',
      cleanNote,
      actor,
      hasEta ? 1 : 0,
      hasExtra ? 1 : 0,
      hasExtra ? 1 : 0,
      hasExtraNames ? 1 : 0,
      hasNote ? 1 : 0,
    )
    .run();

  return computeDinnerHeadcount(db, dinnerId);
}

const COMMENT_MENTION_RE = /(?:^|[\s(\[{"',;:])@([a-zA-Z0-9_-]{1,32})(?=$|[\s.,!?;:)\]}"'])/g;

export function parseCommentMentions(
  body: string,
  users: Array<{ slug: string; name: string }>,
): string[] {
  const byToken = new Map<string, string>();
  for (const u of users) {
    const slug = String(u.slug || '').trim();
    const name = String(u.name || '').trim();
    if (!slug) continue;
    byToken.set(slug.toLowerCase(), slug);
    if (name) {
      byToken.set(name.toLowerCase(), slug);
      const firstName = name.split(/\s+/)[0];
      if (firstName) byToken.set(firstName.toLowerCase(), slug);
    }
  }

  const found: string[] = [];
  const seen = new Set<string>();
  for (const match of body.matchAll(COMMENT_MENTION_RE)) {
    const token = (match[1] || '').toLowerCase();
    const matchedSlug = byToken.get(token);
    if (matchedSlug && !seen.has(matchedSlug)) {
      seen.add(matchedSlug);
      found.push(matchedSlug);
    }
  }
  return found;
}

export async function getDinnerComments(db: D1Database, dinnerId: number): Promise<DinnerCommentViewRow[]> {
  const rows = (
    await db
      .prepare(
        `SELECT c.id, c.dinner_id, c.parent_comment_id, c.user_slug, u.name AS user_name, c.body, c.mentioned_slugs, c.created_at
         FROM dinner_comments c
         LEFT JOIN users u ON u.slug = c.user_slug
         WHERE c.dinner_id = ?
         ORDER BY c.created_at ASC, c.id ASC`,
      )
      .bind(dinnerId)
      .all<{
        id: number;
        dinner_id: number;
        parent_comment_id: number | null;
        user_slug: string;
        user_name: string | null;
        body: string;
        mentioned_slugs: string;
        created_at: string;
      }>()
  ).results ?? [];

  return rows.map((r) => {
    let mentioned: string[] = [];
    try {
      const parsed = JSON.parse(r.mentioned_slugs);
      if (Array.isArray(parsed)) {
        mentioned = parsed.filter((s): s is string => typeof s === 'string' && s.length > 0);
      }
    } catch {
      mentioned = [];
    }
    return {
      id: Number(r.id),
      dinner_id: Number(r.dinner_id),
      parent_comment_id: r.parent_comment_id != null ? Number(r.parent_comment_id) : null,
      user_slug: r.user_slug,
      user_name: r.user_name ?? null,
      body: r.body,
      mentioned_slugs: mentioned,
      created_at: r.created_at,
    };
  });
}

export async function addDinnerComment(
  env: Env,
  dinnerId: number,
  author: UserRow,
  rawBody: string,
  parentCommentId?: number | null,
): Promise<{
  comment: DinnerCommentViewRow;
  comments: DinnerCommentViewRow[];
  notifiedSlugs: string[];
  notifiedEveryone: boolean;
  pushResult: { sent: number; failed: number; removed: number };
}> {
  const cleanBody = String(rawBody || '').trim();
  if (!cleanBody) {
    throw new Error('Comment cannot be empty');
  }
  if (cleanBody.length > 500) {
    throw new Error('Comment must be 500 characters or fewer');
  }

  const dinner = await env.DB.prepare(
    `SELECT d.id, d.dinner_date, d.day_of_week, r.name AS restaurant_name
     FROM dinners d
     LEFT JOIN restaurants r ON r.id = d.restaurant_id
     WHERE d.id = ?`,
  )
    .bind(dinnerId)
    .first<{ id: number; dinner_date: string; day_of_week: string; restaurant_name: string | null }>();
  if (!dinner) {
    throw new Error('Dinner not found');
  }

  let resolvedParentId: number | null = null;
  let replyTargetSlug: string | null = null;
  let replyTargetName: string | null = null;
  if (parentCommentId !== undefined && parentCommentId !== null) {
    if (!Number.isInteger(parentCommentId) || parentCommentId <= 0) {
      throw new Error('Valid parentCommentId is required');
    }
    const parent = await env.DB.prepare(
      `SELECT c.id, c.dinner_id, c.user_slug, u.name AS user_name, c.parent_comment_id
       FROM dinner_comments c
       LEFT JOIN users u ON u.slug = c.user_slug
       WHERE c.id = ?`,
    )
      .bind(parentCommentId)
      .first<{
        id: number;
        dinner_id: number;
        user_slug: string;
        user_name: string | null;
        parent_comment_id: number | null;
      }>();
    if (!parent || Number(parent.dinner_id) !== dinnerId) {
      throw new Error('Parent comment not found');
    }
    // Keep threads 1 level deep so mobile conversations stay clean
    resolvedParentId = parent.parent_comment_id != null ? Number(parent.parent_comment_id) : Number(parent.id);
    replyTargetSlug = parent.user_slug;
    replyTargetName = parent.user_name ?? null;
  }

  const crewUsers = (
    await env.DB.prepare(
      "SELECT slug, name FROM users WHERE email NOT LIKE '%@history.local' ORDER BY COALESCE(rotation_order, 99), id",
    )
      .all<{ slug: string; name: string }>()
  ).results ?? [];

  const mentionedSlugs = parseCommentMentions(cleanBody, crewUsers);

  const ins = await env.DB.prepare(
    `INSERT INTO dinner_comments (dinner_id, parent_comment_id, user_slug, body, mentioned_slugs)
     VALUES (?, ?, ?, ?, ?)`,
  )
    .bind(dinnerId, resolvedParentId, author.slug, cleanBody, JSON.stringify(mentionedSlugs))
    .run();

  const commentId = Number(ins.meta.last_row_id);

  const notifyReplySlug = replyTargetSlug && replyTargetSlug !== author.slug ? replyTargetSlug : null;
  const hasExplicitMentions = mentionedSlugs.length > 0;
  const otherMentionSlugs = hasExplicitMentions
    ? mentionedSlugs.filter((s) => s !== notifyReplySlug)
    : [];
  const broadcastSlugs = hasExplicitMentions
    ? []
    : crewUsers
        .map((u) => u.slug)
        .filter((s) => s !== author.slug && s !== notifyReplySlug);
  const notifiedSlugs = [
    ...(notifyReplySlug ? [notifyReplySlug] : []),
    ...otherMentionSlugs,
    ...broadcastSlugs,
  ];
  const notifiedEveryone = !hasExplicitMentions && notifiedSlugs.length > 0;

  const contextLabel = dinner.restaurant_name || `${dinner.day_of_week} ${formatShortDate(dinner.dinner_date)}`;
  const snippet = cleanBody.length > 160 ? `${cleanBody.slice(0, 157)}…` : cleanBody;
  let sent = 0;
  let failed = 0;
  let removed = 0;

  if (notifyReplySlug) {
    const replyPush = await sendWebPushToSubscribers(
      env,
      {
        title: `↩️ ${author.name} replied to your comment (${contextLabel})`,
        body: `“${snippet}”`,
        tag: `dinner-comment-${dinnerId}-${commentId}`,
        url: env.APP_URL,
        dinnerId,
      },
      'all',
      [notifyReplySlug],
    );
    sent += replyPush.sent;
    failed += replyPush.failed;
    removed += replyPush.removed;
  }

  if (otherMentionSlugs.length > 0) {
    const mentionPush = await sendWebPushToSubscribers(
      env,
      {
        title: `💬 ${author.name} tagged you (${contextLabel})`,
        body: `“${snippet}”`,
        tag: `dinner-comment-${dinnerId}-${commentId}`,
        url: env.APP_URL,
        dinnerId,
      },
      'all',
      otherMentionSlugs,
    );
    sent += mentionPush.sent;
    failed += mentionPush.failed;
    removed += mentionPush.removed;
  }

  if (broadcastSlugs.length > 0) {
    const broadcastTitle = notifyReplySlug
      ? `💬 ${author.name} replied to ${replyTargetName || notifyReplySlug} (${contextLabel})`
      : `💬 ${author.name} commented (${contextLabel})`;
    const broadcastPush = await sendWebPushToSubscribers(
      env,
      {
        title: broadcastTitle,
        body: `“${snippet}”`,
        tag: `dinner-comment-${dinnerId}-${commentId}`,
        url: env.APP_URL,
        dinnerId,
      },
      'all',
      broadcastSlugs,
    );
    sent += broadcastPush.sent;
    failed += broadcastPush.failed;
    removed += broadcastPush.removed;
  }

  const pushResult = { sent, failed, removed };
  const comments = await getDinnerComments(env.DB, dinnerId);
  const comment = comments.find((c) => c.id === commentId) ?? comments[comments.length - 1];
  return { comment, comments, notifiedSlugs, notifiedEveryone, pushResult };
}

export async function deleteDinnerComment(
  db: D1Database,
  commentId: number,
  userSlug: string,
): Promise<{ deleted: true; id: number; dinnerId: number; comments: DinnerCommentViewRow[] }> {
  const existing = await db
    .prepare('SELECT id, dinner_id, user_slug FROM dinner_comments WHERE id = ?')
    .bind(commentId)
    .first<{ id: number; dinner_id: number; user_slug: string }>();
  if (!existing) {
    throw new Error('Comment not found');
  }
  if (existing.user_slug !== userSlug) {
    throw new Error('Forbidden: you can only delete your own comments');
  }
  await db.prepare('DELETE FROM dinner_comments WHERE id = ? OR parent_comment_id = ?').bind(commentId, commentId).run();
  const comments = await getDinnerComments(db, Number(existing.dinner_id));
  return { deleted: true, id: commentId, dinnerId: Number(existing.dinner_id), comments };
}

export function parseMealPrice(input: unknown): number | null {
  if (input === undefined || input === null || input === '') return null;
  const rawNum = typeof input === 'string'
    ? parseFloat(input.replace(/[^0-9.]/g, ''))
    : Number(input);
  if (isNaN(rawNum) || !isFinite(rawNum) || rawNum < 0 || rawNum > 10000) return null;
  return Math.round(rawNum * 100) / 100;
}

export async function submitRating(
  db: D1Database,
  dinnerId: number,
  userSlug: string,
  score: number,
  dish: string,
  comment: string,
  priceInput?: unknown,
  appetizerInput?: string,
) {
  const dinner = await db
    .prepare('SELECT id, restaurant_id FROM dinners WHERE id = ?')
    .bind(dinnerId)
    .first<{ id: number; restaurant_id: number | null }>();
  if (!dinner) throw new Error('Dinner not found');

  const cleanDish = dish.trim().slice(0, 140);
  const cleanAppetizer = (appetizerInput ?? '').trim().slice(0, 140);
  const cleanComment = comment.trim().slice(0, 500);
  const price = parseMealPrice(priceInput);

  await db
    .prepare(
      `INSERT INTO ratings (dinner_id, restaurant_id, user_slug, score, dish, appetizer, comment, price, rated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(dinner_id, user_slug)
       DO UPDATE SET restaurant_id = excluded.restaurant_id, score = excluded.score, dish = excluded.dish, appetizer = excluded.appetizer, comment = excluded.comment, price = excluded.price, rated_at = datetime('now')`,
    )
    .bind(dinnerId, dinner.restaurant_id ?? null, userSlug, score, cleanDish, cleanAppetizer, cleanComment, price)
    .run();

  await recalcRestaurantAvgRating(db, dinner.restaurant_id);

  return {
    dinner_id: dinnerId,
    restaurant_id: dinner.restaurant_id,
    score,
    dish: cleanDish,
    appetizer: cleanAppetizer,
    comment: cleanComment,
    price,
  };
}

export async function setDinnerMealPrice(
  db: D1Database,
  dinnerId: number,
  priceInput: unknown,
) {
  const price = parseMealPrice(priceInput);
  await db
    .prepare("UPDATE dinners SET meal_price = ?, updated_at = datetime('now') WHERE id = ?")
    .bind(price, dinnerId)
    .run();
  return { dinner_id: dinnerId, meal_price: price };
}

export async function applyRotationOverride(
  db: D1Database,
  dinnerId: number,
  action: 'pass' | 'swap' | 'assign',
  targetSlug: string | null,
  actorSlug: string,
  env?: Env,
  targetDinnerId?: number | null,
): Promise<{ dinner: DinnerRow; swappedDinner?: DinnerRow | null; changed: boolean }> {
  const dinner = await db.prepare('SELECT * FROM dinners WHERE id = ?').bind(dinnerId).first<DinnerRow>();
  if (!dinner) throw new Error('Dinner not found');
  if (dinner.is_historical === 1) throw new Error('Historical dinners cannot be changed');
  if (dinner.status === 'completed') throw new Error('Completed dinner cannot be changed');
  if (dinner.status === 'cancelled') throw new Error('This night has been cancelled');

  const rotUsers =
    (await db.prepare('SELECT * FROM users WHERE is_rotation = 1 ORDER BY rotation_order ASC, id ASC').all<UserRow>())
      .results ?? [];
  const activeUsers =
    (
      await db
        .prepare(
          `SELECT * FROM users
           WHERE email NOT LIKE '%@history.local'
           ORDER BY COALESCE(rotation_order, 99), id`,
        )
        .all<UserRow>()
    ).results ?? [];

  const fromSlug = dinner.host_slug || actorSlug;
  const cleanTargetSlug = targetSlug ? targetSlug.trim().toLowerCase() : null;
  const activeMap = new Map(activeUsers.map((u) => [u.slug, u]));
  const idsToSync: number[] = [];
  let swappedDinnerId: number | null = null;

  if (action === 'assign') {
    if (!cleanTargetSlug) throw new Error('Choose a crew member to assign');
    const toUser = activeMap.get(cleanTargetSlug);
    if (!toUser) throw new Error('Crew member not found or inactive');
    if (toUser.slug === dinner.host_slug) {
      return { dinner, swappedDinner: null, changed: false };
    }

    await updateDinnerHost(db, dinner, toUser.slug, toUser.name);
    await db
      .prepare(
        'INSERT INTO rotation_overrides (dinner_id, action, from_slug, to_slug, actor_slug) VALUES (?, ?, ?, ?, ?)',
      )
      .bind(dinner.id, 'assign', fromSlug, toUser.slug, actorSlug)
      .run();
    idsToSync.push(dinner.id);
  } else if (action === 'pass') {
    if (rotUsers.length < 2) {
      throw new Error('At least 2 members must be in the rotation to pass a turn');
    }
    let toUser = cleanTargetSlug ? rotUsers.find((u) => u.slug === cleanTargetSlug) : undefined;
    if (cleanTargetSlug && !toUser) {
      throw new Error('Target host is not in the active rotation');
    }
    if (!toUser) {
      const idx = rotUsers.findIndex((u) => u.slug === fromSlug);
      toUser = rotUsers[(idx >= 0 ? idx + 1 : 0) % rotUsers.length];
    }
    if (toUser.slug === dinner.host_slug) {
      throw new Error('Cannot pass turn to the current host');
    }

    await updateDinnerHost(db, dinner, toUser.slug, toUser.name);
    await db
      .prepare(
        'INSERT INTO rotation_overrides (dinner_id, action, from_slug, to_slug, actor_slug) VALUES (?, ?, ?, ?, ?)',
      )
      .bind(dinner.id, 'pass', fromSlug, toUser.slug, actorSlug)
      .run();
    idsToSync.push(dinner.id);
  } else {
    // action === 'swap'
    if (targetDinnerId !== undefined && targetDinnerId !== null) {
      if (!Number.isInteger(targetDinnerId) || targetDinnerId <= 0 || targetDinnerId === dinner.id) {
        throw new Error('Choose a different week to swap with');
      }
      const targetDinner = await db.prepare('SELECT * FROM dinners WHERE id = ?').bind(targetDinnerId).first<DinnerRow>();
      if (!targetDinner) throw new Error('Target week not found');
      if (targetDinner.is_historical === 1) throw new Error('Historical dinners cannot be swapped');
      if (targetDinner.status === 'completed') throw new Error('Completed dinners cannot be swapped');
      if (targetDinner.status === 'cancelled') throw new Error('Cancelled weeks cannot be swapped');
      if (targetDinner.host_slug && targetDinner.host_slug === dinner.host_slug) {
        throw new Error('Both weeks already have the same host');
      }

      const dinnerUser = dinner.host_slug ? activeMap.get(dinner.host_slug) : undefined;
      const targetUser = targetDinner.host_slug ? activeMap.get(targetDinner.host_slug) : undefined;
      const targetHostSlug = targetUser?.slug ?? targetDinner.host_slug;
      const targetHostLabel = targetUser?.name ?? targetDinner.host_label;
      const sourceHostSlug = dinnerUser?.slug ?? dinner.host_slug;
      const sourceHostLabel = dinnerUser?.name ?? dinner.host_label;

      await updateDinnerHost(db, targetDinner, sourceHostSlug, sourceHostLabel);
      await updateDinnerHost(db, dinner, targetHostSlug, targetHostLabel);
      await db
        .prepare(
          'INSERT INTO rotation_overrides (dinner_id, action, from_slug, to_slug, actor_slug) VALUES (?, ?, ?, ?, ?)',
        )
        .bind(dinner.id, 'swap', fromSlug, targetHostSlug || '', actorSlug)
        .run();

      swappedDinnerId = targetDinner.id;
      idsToSync.push(dinner.id, targetDinner.id);
    } else {
      if (!cleanTargetSlug) throw new Error('Choose a host or week to swap with');
      if (cleanTargetSlug === dinner.host_slug) {
        throw new Error('Cannot swap a host with themselves');
      }
      const toUser = rotUsers.find((u) => u.slug === cleanTargetSlug);
      if (!toUser) throw new Error('Target host is not in the active rotation');

      await ensureRotationHorizon(db);

      let futureTarget = await db
        .prepare(
          `SELECT * FROM dinners
           WHERE is_historical = 0
             AND status NOT IN ('completed', 'cancelled')
             AND dinner_date > ?
             AND host_slug = ?
           ORDER BY dinner_date ASC LIMIT 1`,
        )
        .bind(dinner.dinner_date, toUser.slug)
        .first<DinnerRow>();

      if (!futureTarget) {
        futureTarget = await db
          .prepare(
            `SELECT * FROM dinners
             WHERE is_historical = 0
               AND status NOT IN ('completed', 'cancelled')
               AND id != ?
               AND host_slug = ?
             ORDER BY dinner_date ASC LIMIT 1`,
          )
          .bind(dinner.id, toUser.slug)
          .first<DinnerRow>();
      }

      if (futureTarget) {
        const fromUser = activeMap.get(fromSlug);
        await updateDinnerHost(db, futureTarget, fromSlug, fromUser?.name ?? dinner.host_label);
        swappedDinnerId = futureTarget.id;
      }

      await updateDinnerHost(db, dinner, toUser.slug, toUser.name);
      await db
        .prepare(
          'INSERT INTO rotation_overrides (dinner_id, action, from_slug, to_slug, actor_slug) VALUES (?, ?, ?, ?, ?)',
        )
        .bind(dinner.id, 'swap', fromSlug, toUser.slug, actorSlug)
        .run();

      idsToSync.push(dinner.id);
      if (swappedDinnerId) idsToSync.push(swappedDinnerId);
    }
  }

  const updated = (await db.prepare('SELECT * FROM dinners WHERE id = ?').bind(dinner.id).first<DinnerRow>())!;
  const swappedDinner = swappedDinnerId
    ? await db.prepare('SELECT * FROM dinners WHERE id = ?').bind(swappedDinnerId).first<DinnerRow>()
    : null;

  if (env) {
    for (const idToSync of idsToSync) {
      const row =
        idToSync === dinner.id
          ? updated
          : idToSync === swappedDinnerId && swappedDinner
            ? swappedDinner
            : await db.prepare('SELECT * FROM dinners WHERE id = ?').bind(idToSync).first<DinnerRow>();
      if (!row) continue;
      const place = row.restaurant_id
        ? await db.prepare('SELECT * FROM restaurants WHERE id = ?').bind(row.restaurant_id).first<RestaurantRow>()
        : null;
      await syncCalendarAndPersistEventId(env, row, place, { createIfMissing: false });
    }
  }

  return { dinner: updated, swappedDinner, changed: true };
}

export async function updateRotationOrder(
  env: Env,
  orderInput: unknown,
  applyToUpcoming = true,
): Promise<{
  rotation: UserRow[];
  users: UserRow[];
  updatedDinnerIds: number[];
}> {
  if (!Array.isArray(orderInput) || orderInput.length === 0) {
    throw new Error('At least one crew member must be in the rotation');
  }

  const normalizedOrder: string[] = [];
  const seen = new Set<string>();
  for (const raw of orderInput) {
    if (typeof raw !== 'string') {
      throw new Error('Invalid crew member slug in rotation order');
    }
    const slug = raw.trim().toLowerCase();
    if (!slug) {
      throw new Error('Invalid crew member slug in rotation order');
    }
    if (seen.has(slug)) {
      throw new Error('Duplicate crew members in rotation order');
    }
    seen.add(slug);
    normalizedOrder.push(slug);
  }

  const activeUsers =
    (
      await env.DB.prepare(
        `SELECT * FROM users
         WHERE email NOT LIKE '%@history.local'
         ORDER BY COALESCE(rotation_order, 99), id`,
      ).all<UserRow>()
    ).results ?? [];
  const activeMap = new Map(activeUsers.map((u) => [u.slug, u]));

  for (const slug of normalizedOrder) {
    if (!activeMap.has(slug)) {
      throw new Error(`Unknown or inactive crew member: ${slug}`);
    }
  }

  await env.DB.prepare("UPDATE users SET is_rotation = 0, rotation_order = NULL WHERE email NOT LIKE '%@history.local'").run();
  for (let i = 0; i < normalizedOrder.length; i++) {
    await env.DB.prepare('UPDATE users SET is_rotation = 1, rotation_order = ? WHERE slug = ?')
      .bind(i + 1, normalizedOrder[i])
      .run();
  }

  const rotation =
    (await env.DB.prepare('SELECT * FROM users WHERE is_rotation = 1 ORDER BY rotation_order ASC, id ASC').all<UserRow>())
      .results ?? [];

  const updatedDinnerIds: number[] = [];
  if (applyToUpcoming) {
    const active = await getActiveDinner(env.DB);
    if (active) {
      const upcomingDinners =
        (
          await env.DB.prepare(
            `SELECT * FROM dinners
             WHERE is_historical = 0
               AND status NOT IN ('completed', 'cancelled')
               AND dinner_date > ?
             ORDER BY dinner_date ASC`,
          )
            .bind(active.dinner_date)
            .all<DinnerRow>()
        ).results ?? [];

      const priorHostRows =
        (
          await env.DB.prepare(
            `SELECT host_slug FROM dinners
             WHERE status != 'cancelled' AND dinner_date <= ?
             ORDER BY dinner_date DESC
             LIMIT ?`,
          )
            .bind(active.dinner_date, Math.max(5, rotation.length))
            .all<{ host_slug: string | null }>()
        ).results ?? [];

      const recentHostsDesc: Array<string | null | undefined> = priorHostRows.map((r) => r.host_slug);

      for (const d of upcomingDinners) {
        const isCommitted =
          d.status !== 'scheduled' ||
          d.restaurant_id !== null ||
          Boolean(d.noon_draw_ids) ||
          Boolean(d.night_locked_at);
        if (isCommitted) {
          recentHostsDesc.unshift(d.host_slug);
          continue;
        }
        const nextHost = pickNextRotationHost(rotation, recentHostsDesc);
        if (d.host_slug !== nextHost.slug || d.host_label !== nextHost.name) {
          await updateDinnerHost(env.DB, d, nextHost.slug, nextHost.name);
          updatedDinnerIds.push(d.id);
          if (d.gcal_event_id) {
            const refreshed = await env.DB.prepare('SELECT * FROM dinners WHERE id = ?').bind(d.id).first<DinnerRow>();
            if (refreshed) {
              await syncCalendarAndPersistEventId(env, refreshed, null, { createIfMissing: false });
            }
          }
        }
        recentHostsDesc.unshift(nextHost.slug);
      }
    }
    await ensureRotationHorizon(env.DB);
  }

  const users =
    (
      await env.DB.prepare(
        `SELECT id, slug, name, avatar_class, initials, is_rotation, rotation_order,
                CASE WHEN email NOT LIKE '%@history.local' THEN 1 ELSE 0 END AS is_active
         FROM users
         ORDER BY COALESCE(rotation_order, 99), id`,
      ).all<UserRow>()
    ).results ?? [];

  return { rotation, users, updatedDinnerIds };
}

export async function createRestaurant(
  db: D1Database,
  input: { name: string; address?: string; city?: string; lat?: number | null; lng?: number | null; cuisine?: string },
): Promise<RestaurantRow> {
  const cleanName = input.name.trim();
  if (!cleanName) throw new Error('Restaurant name required');

  const baseSlug = slugify(cleanName);
  const existing = await db.prepare('SELECT * FROM restaurants WHERE slug = ? LIMIT 1').bind(baseSlug).first<RestaurantRow>();
  if (existing) return existing;

  const res = await db
    .prepare(
      `INSERT INTO restaurants (slug, name, address, city, lat, lng, visit_count, source, cuisine, discovered_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, 'manual', ?, date('now'))`,
    )
    .bind(
      baseSlug,
      cleanName,
      (input.address || '').trim(),
      (input.city || 'Wichita').trim(),
      input.lat ?? null,
      input.lng ?? null,
      (input.cuisine || '').trim(),
    )
    .run();

  const id = res.meta.last_row_id;
  return (await db.prepare('SELECT * FROM restaurants WHERE id = ?').bind(id).first<RestaurantRow>())!;
}

const GENERIC_MATCH_SUFFIXES =
  /\b(restaurant|bar\s*&\s*grill|bar\s+and\s+grill|grill|cafe|kitchen|bistro|eatery|diner|cantina|pizzeria|steakhouse|pub)\b/g;

export function normalizeRestaurantMatchName(name: string): string {
  const decoded = String(name || '')
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&amp;/gi, '&')
    .replace(/&#038;/g, '&')
    .replace(/['’`]/g, '')
    .toLowerCase();
  const base = decoded
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^the\s+/, '');
  const stripped = base.replace(GENERIC_MATCH_SUFFIXES, '').replace(/\s+/g, ' ').trim();
  return stripped.length >= 4 ? stripped : base;
}

export function extractStreetNumber(address: string): string | null {
  const m = String(address || '').match(/\b(\d{2,5})\s+[a-z0-9]/i);
  return m ? m[1] : null;
}

async function runBatchedStatements(db: D1Database, stmts: D1PreparedStatement[], chunkSize = 50): Promise<void> {
  for (let i = 0; i < stmts.length; i += chunkSize) {
    await db.batch(stmts.slice(i, i + chunkSize));
  }
}

function makeUniqueSlug(baseName: string, address: string, city: string, usedSlugs: Set<string>): string {
  const base = slugify(baseName);
  if (!usedSlugs.has(base)) {
    usedSlugs.add(base);
    return base;
  }
  const streetNum = extractStreetNumber(address);
  if (streetNum) {
    const withNum = `${base}-${streetNum}`;
    if (!usedSlugs.has(withNum)) {
      usedSlugs.add(withNum);
      return withNum;
    }
  }
  const citySlug = slugify(city || '');
  if (citySlug && citySlug !== 'place' && citySlug !== 'wichita') {
    const withCity = `${base}-${citySlug}`;
    if (!usedSlugs.has(withCity)) {
      usedSlugs.add(withCity);
      return withCity;
    }
  }
  let idx = 2;
  while (usedSlugs.has(`${base}-${idx}`)) idx += 1;
  const candidate = `${base}-${idx}`;
  usedSlugs.add(candidate);
  return candidate;
}

export async function getRestaurantSyncStatus(db: D1Database) {
  const latestRun = await db
    .prepare('SELECT * FROM restaurant_sync_runs ORDER BY id DESC LIMIT 1')
    .first<RestaurantSyncRunRow>();
  const recentRuns = (
    await db.prepare('SELECT * FROM restaurant_sync_runs ORDER BY id DESC LIMIT 10').all<RestaurantSyncRunRow>()
  ).results ?? [];
  const pendingFlags = (
    await db
      .prepare(
        `SELECT f.*, r.name AS restaurant_name, r.slug AS restaurant_slug, r.visit_count
         FROM restaurant_closing_flags f
         JOIN restaurants r ON r.id = f.restaurant_id
         WHERE f.status = 'pending'
         ORDER BY r.visit_count DESC, f.post_date DESC, f.id DESC`,
      )
      .all<RestaurantClosingFlagRow>()
  ).results ?? [];
  const counts = await db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM restaurants WHERE visit_count >= 1) AS visited_places,
         (SELECT COUNT(*) FROM restaurants WHERE visit_count = 0 AND is_closed = 0) AS untried_places,
         (SELECT COUNT(*) FROM restaurants WHERE is_closed = 1) AS closed_places,
         (SELECT COUNT(*) FROM restaurants WHERE eb_review_url IS NOT NULL) AS eb_reviewed_places,
         (SELECT COUNT(*) FROM restaurant_closing_flags WHERE status = 'pending') AS pending_flags`,
    )
    .first<{
      visited_places: number;
      untried_places: number;
      closed_places: number;
      eb_reviewed_places: number;
      pending_flags: number;
    }>();
  const restaurants = (
    await db
      .prepare(
        `SELECT id, slug, name, address, city, lat, lng, visit_count, last_visited,
                is_closed, closed_at, closed_reason, closed_source_url, status_locked,
                source, source_external_id, source_url, cuisine, discovered_at,
                eb_review_url, eb_review_date, eb_review_title
         FROM restaurants
         ORDER BY visit_count DESC, id ASC`,
      )
      .all<RestaurantRow>()
  ).results ?? [];

  return { latestRun: latestRun ?? null, recentRuns, pendingFlags, counts, restaurants };
}

export function isVerifiedEbReviewUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!/^https?:\/\/(?:www\.)?wichitabyeb\.com\/.+/i.test(trimmed)) return false;
  if (/\/directory-restaurants\//i.test(trimmed)) return false;
  return true;
}

function shouldApplyEbReviewUpdate(
  existing: { eb_review_url: string | null; eb_review_date: string | null; eb_review_title: string },
  incomingUrl: string | null | undefined,
  incomingDate: string | null | undefined,
  incomingTitle: string,
): { url: string; date: string | null; title: string } | null {
  if (!incomingUrl || !isVerifiedEbReviewUrl(incomingUrl)) return null;
  const cleanUrl = incomingUrl.trim();
  const cleanDate = incomingDate ? incomingDate.trim().slice(0, 10) : null;
  if (cleanDate && !/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) return null;
  const cleanTitle = incomingTitle.trim();

  if (!existing.eb_review_url) {
    return { url: cleanUrl, date: cleanDate, title: cleanTitle };
  }
  const exDate = existing.eb_review_date || '';
  if (cleanDate && (!exDate || cleanDate > exDate)) {
    return { url: cleanUrl, date: cleanDate, title: cleanTitle };
  }
  if (cleanDate && exDate === cleanDate && !existing.eb_review_title && cleanTitle) {
    return {
      url: existing.eb_review_url,
      date: existing.eb_review_date,
      title: cleanTitle,
    };
  }
  return null;
}

export async function applyRestaurantSync(db: D1Database, payload: RestaurantSyncPayload) {
  const mode = payload.mode || 'weekly';
  const cursorPostDate = payload.cursorPostDate ?? null;
  const recordRun = payload.recordRun !== false;
  const upserts = Array.isArray(payload.upserts) ? payload.upserts : [];
  const reviews = Array.isArray(payload.reviews) ? payload.reviews : [];
  const closings = Array.isArray(payload.closings) ? payload.closings : [];
  const flags = Array.isArray(payload.flags) ? payload.flags : [];

  type ExistingRow = {
    id: number;
    slug: string;
    name: string;
    address: string;
    city: string;
    lat: number | null;
    lng: number | null;
    visit_count: number;
    is_closed: number;
    status_locked: number;
    source: string;
    source_external_id: string | null;
    source_url: string | null;
    cuisine: string;
    discovered_at: string | null;
    eb_review_url: string | null;
    eb_review_date: string | null;
    eb_review_title: string;
  };

  const loadAll = async (): Promise<ExistingRow[]> =>
    (
      await db
        .prepare(
          `SELECT id, slug, name, address, city, lat, lng, visit_count, is_closed, status_locked,
                  source, source_external_id, source_url, cuisine, discovered_at,
                  eb_review_url, eb_review_date, eb_review_title
           FROM restaurants
           ORDER BY id ASC`,
        )
        .all<ExistingRow>()
    ).results ?? [];

  let existingRows = await loadAll();
  const usedSlugs = new Set(existingRows.map((r) => r.slug));
  const byExtId = new Map<string, ExistingRow>();
  const bySlug = new Map<string, ExistingRow>();
  const byNormName = new Map<string, ExistingRow[]>();

  const indexRow = (r: ExistingRow) => {
    if (r.source_external_id) byExtId.set(r.source_external_id, r);
    bySlug.set(r.slug, r);
    const norm = normalizeRestaurantMatchName(r.name);
    if (norm) {
      const list = byNormName.get(norm) ?? [];
      list.push(r);
      byNormName.set(norm, list);
    }
  };
  for (const r of existingRows) indexRow(r);

  const findMatchingExisting = (
    name: string,
    address: string,
    city: string,
    sourceExternalId?: string | null,
    slugHint?: string,
  ): ExistingRow | undefined => {
    if (sourceExternalId && byExtId.has(sourceExternalId)) {
      return byExtId.get(sourceExternalId);
    }
    const candidateStreet = extractStreetNumber(address);
    const streetsConflict = (row: ExistingRow) => {
      const existingStreet = extractStreetNumber(row.address);
      if (candidateStreet && existingStreet && candidateStreet !== existingStreet) return true;
      if (
        !candidateStreet &&
        !existingStreet &&
        city &&
        row.city &&
        city.toLowerCase() !== row.city.toLowerCase()
      ) {
        return true;
      }
      return false;
    };

    const targetSlug = slugHint || slugify(name);
    const slugMatch = bySlug.get(targetSlug);
    if (slugMatch && !streetsConflict(slugMatch)) {
      return slugMatch;
    }

    const norm = normalizeRestaurantMatchName(name);
    if (norm && norm.length >= 4) {
      const candidates = byNormName.get(norm) ?? [];
      if (candidateStreet) {
        const sameStreet = candidates.find((c) => extractStreetNumber(c.address) === candidateStreet);
        if (sameStreet) return sameStreet;
      }
      const compatible = candidates.find((c) => !streetsConflict(c));
      if (compatible) return compatible;
    }
    return undefined;
  };

  const upsertStmts: D1PreparedStatement[] = [];
  const added: Array<{ name: string; slug: string; city: string; cuisine: string; sourceUrl: string | null }> = [];
  let updatedCount = 0;

  for (const raw of upserts) {
    const cleanName = String(raw.name || '').trim();
    if (!cleanName) continue;
    const cleanAddr = String(raw.address || '').trim();
    const cleanCity = String(raw.city || 'Wichita').trim() || 'Wichita';
    const cleanCuisine = String(raw.cuisine || '').trim();
    const cleanExtId = raw.sourceExternalId ? String(raw.sourceExternalId).trim() : null;
    const cleanUrl = raw.sourceUrl ? String(raw.sourceUrl).trim() : null;
    const cleanDiscovered = raw.discoveredAt ? String(raw.discoveredAt).trim() : null;
    const cleanSource = raw.source || 'wichitabyeb_dir';
    const lat = typeof raw.lat === 'number' && Number.isFinite(raw.lat) ? raw.lat : null;
    const lng = typeof raw.lng === 'number' && Number.isFinite(raw.lng) ? raw.lng : null;

    const match = findMatchingExisting(cleanName, cleanAddr, cleanCity, cleanExtId);
    if (match) {
      const sets: string[] = [];
      const binds: unknown[] = [];
      if (!match.address && cleanAddr) {
        sets.push('address = ?');
        binds.push(cleanAddr);
        match.address = cleanAddr;
      }
      if ((!match.city || match.city === 'Wichita') && cleanCity && cleanCity !== match.city && cleanAddr) {
        sets.push('city = ?');
        binds.push(cleanCity);
        match.city = cleanCity;
      }
      if (match.lat === null && lat !== null) {
        sets.push('lat = ?');
        binds.push(lat);
        match.lat = lat;
      }
      if (match.lng === null && lng !== null) {
        sets.push('lng = ?');
        binds.push(lng);
        match.lng = lng;
      }
      if (!match.cuisine && cleanCuisine) {
        sets.push('cuisine = ?');
        binds.push(cleanCuisine);
        match.cuisine = cleanCuisine;
      }
      if (!match.source_url && cleanUrl) {
        sets.push('source_url = ?');
        binds.push(cleanUrl);
        match.source_url = cleanUrl;
      }
      if (!match.source_external_id && cleanExtId && !byExtId.has(cleanExtId)) {
        sets.push('source_external_id = ?');
        binds.push(cleanExtId);
        match.source_external_id = cleanExtId;
        byExtId.set(cleanExtId, match);
      }
      if (!match.discovered_at && cleanDiscovered) {
        sets.push('discovered_at = ?');
        binds.push(cleanDiscovered);
        match.discovered_at = cleanDiscovered;
      }
      const nextEb = shouldApplyEbReviewUpdate(
        match,
        raw.ebReviewUrl ?? null,
        raw.ebReviewDate ?? null,
        String(raw.ebReviewTitle || ''),
      );
      if (nextEb) {
        sets.push('eb_review_url = ?', 'eb_review_date = ?', 'eb_review_title = ?');
        binds.push(nextEb.url, nextEb.date, nextEb.title);
        match.eb_review_url = nextEb.url;
        match.eb_review_date = nextEb.date;
        match.eb_review_title = nextEb.title;
      }
      if (sets.length > 0) {
        upsertStmts.push(
          db.prepare(`UPDATE restaurants SET ${sets.join(', ')} WHERE id = ?`).bind(...binds, match.id),
        );
        updatedCount += 1;
      }
      continue;
    }

    const cleanEbUrl = raw.ebReviewUrl && isVerifiedEbReviewUrl(raw.ebReviewUrl) ? String(raw.ebReviewUrl).trim() : null;
    const cleanEbDate =
      cleanEbUrl && raw.ebReviewDate && /^\d{4}-\d{2}-\d{2}/.test(String(raw.ebReviewDate).trim())
        ? String(raw.ebReviewDate).trim().slice(0, 10)
        : null;
    const cleanEbTitle = cleanEbUrl ? String(raw.ebReviewTitle || '').trim() : '';

    const newSlug = makeUniqueSlug(cleanName, cleanAddr, cleanCity, usedSlugs);
    upsertStmts.push(
      db
        .prepare(
          `INSERT INTO restaurants (
             slug, name, address, city, lat, lng, visit_count,
             is_closed, status_locked, source, source_external_id, source_url, cuisine, discovered_at,
             eb_review_url, eb_review_date, eb_review_title
           ) VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          newSlug,
          cleanName,
          cleanAddr,
          cleanCity,
          lat,
          lng,
          cleanSource,
          cleanExtId,
          cleanUrl,
          cleanCuisine,
          cleanDiscovered,
          cleanEbUrl,
          cleanEbDate,
          cleanEbTitle,
        ),
    );
    const placeholder: ExistingRow = {
      id: -1,
      slug: newSlug,
      name: cleanName,
      address: cleanAddr,
      city: cleanCity,
      lat,
      lng,
      visit_count: 0,
      is_closed: 0,
      status_locked: 0,
      source: cleanSource,
      source_external_id: cleanExtId,
      source_url: cleanUrl,
      cuisine: cleanCuisine,
      discovered_at: cleanDiscovered,
      eb_review_url: cleanEbUrl,
      eb_review_date: cleanEbDate,
      eb_review_title: cleanEbTitle,
    };
    indexRow(placeholder);
    added.push({ name: cleanName, slug: newSlug, city: cleanCity, cuisine: cleanCuisine, sourceUrl: cleanUrl });
  }

  if (upsertStmts.length > 0) {
    await runBatchedStatements(db, upsertStmts);
    existingRows = await loadAll();
    byExtId.clear();
    bySlug.clear();
    byNormName.clear();
    for (const r of existingRows) indexRow(r);
  }

  const byId = new Map(existingRows.map((r) => [r.id, r]));
  const resolveTarget = (t: { restaurantId?: number; slug?: string; sourceExternalId?: string | null; name?: string }) => {
    if (t.restaurantId && byId.has(Number(t.restaurantId))) return byId.get(Number(t.restaurantId));
    if (t.sourceExternalId && byExtId.has(t.sourceExternalId)) return byExtId.get(t.sourceExternalId);
    if (t.slug && bySlug.has(t.slug)) return bySlug.get(t.slug);
    if (t.name) return findMatchingExisting(t.name, '', '', t.sourceExternalId ?? null, t.slug);
    return undefined;
  };

  const reviewStmts: D1PreparedStatement[] = [];
  const reviewsUpdated: Array<{ id: number; name: string; ebReviewUrl: string; ebReviewDate: string | null }> = [];
  let reviewsSkippedInvalid = 0;

  for (const rv of reviews) {
    if (!isVerifiedEbReviewUrl(rv?.ebReviewUrl)) {
      reviewsSkippedInvalid += 1;
      continue;
    }
    const target = resolveTarget(rv);
    if (!target) continue;
    const nextEb = shouldApplyEbReviewUpdate(
      target,
      rv.ebReviewUrl,
      rv.ebReviewDate ?? null,
      String(rv.ebReviewTitle || ''),
    );
    if (!nextEb) continue;
    target.eb_review_url = nextEb.url;
    target.eb_review_date = nextEb.date;
    target.eb_review_title = nextEb.title;
    reviewStmts.push(
      db
        .prepare(
          `UPDATE restaurants
           SET eb_review_url = ?, eb_review_date = ?, eb_review_title = ?
           WHERE id = ?`,
        )
        .bind(nextEb.url, nextEb.date, nextEb.title, target.id),
    );
    reviewsUpdated.push({
      id: target.id,
      name: target.name,
      ebReviewUrl: nextEb.url,
      ebReviewDate: nextEb.date,
    });
  }

  if (reviewStmts.length > 0) {
    await runBatchedStatements(db, reviewStmts);
  }

  const todayStr = getCentralDateStr(new Date(), 'America/Chicago');
  const closingStmts: D1PreparedStatement[] = [];
  const closed: Array<{ id: number; name: string; visitCount: number; closedAt: string; sourceUrl: string | null }> = [];
  const skippedLocked: Array<{ id: number; name: string }> = [];

  for (const c of closings) {
    const target = resolveTarget(c);
    if (!target) continue;
    if (Number(target.status_locked) === 1) {
      skippedLocked.push({ id: target.id, name: target.name });
      continue;
    }
    if (Number(target.is_closed) === 1) continue;
    const closedDate = (c.closedAt || todayStr).slice(0, 10);
    const reason = (c.reason || 'Reported permanently closed by Wichita By E.B.').trim();
    const srcUrl = c.sourceUrl ? String(c.sourceUrl).trim() : null;
    target.is_closed = 1;
    closingStmts.push(
      db
        .prepare(
          `UPDATE restaurants
           SET is_closed = 1,
               closed_at = ?,
               closed_reason = ?,
               closed_source_url = ?
           WHERE id = ?`,
        )
        .bind(closedDate, reason, srcUrl, target.id),
      db
        .prepare(
          `UPDATE restaurant_closing_flags
           SET status = 'confirmed_closed', resolved_at = datetime('now')
           WHERE restaurant_id = ? AND status = 'pending'`,
        )
        .bind(target.id),
    );
    closed.push({
      id: target.id,
      name: target.name,
      visitCount: Number(target.visit_count || 0),
      closedAt: closedDate,
      sourceUrl: srcUrl,
    });
  }

  if (closingStmts.length > 0) {
    await runBatchedStatements(db, closingStmts);
  }

  const flagged: Array<{
    restaurantId: number;
    restaurantName: string;
    visitCount: number;
    wpPostId: number;
    postTitle: string;
    postUrl: string;
  }> = [];

  for (const f of flags) {
    const target = resolveTarget(f);
    if (!target) continue;
    if (Number(target.status_locked) === 1 || Number(target.is_closed) === 1) continue;
    const res = await db
      .prepare(
        `INSERT OR IGNORE INTO restaurant_closing_flags
           (restaurant_id, wp_post_id, post_title, post_url, post_date, confidence, reason)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        target.id,
        Number(f.wpPostId),
        String(f.postTitle || '').trim(),
        String(f.postUrl || '').trim(),
        String(f.postDate || todayStr).slice(0, 10),
        String(f.confidence || 'ambiguous'),
        String(f.reason || '').trim(),
      )
      .run();
    if (Number(res.meta?.changes ?? 0) > 0) {
      flagged.push({
        restaurantId: target.id,
        restaurantName: target.name,
        visitCount: Number(target.visit_count || 0),
        wpPostId: Number(f.wpPostId),
        postTitle: String(f.postTitle || '').trim(),
        postUrl: String(f.postUrl || '').trim(),
      });
    }
  }

  let runId: number | null = null;
  if (recordRun) {
    const summaryJson = JSON.stringify({
      added: added.slice(0, 100),
      reviewsUpdated: reviewsUpdated.slice(0, 50),
      reviewsUpdatedCount: reviewsUpdated.length,
      closed,
      flagged,
      skippedLocked,
    });
    const runRes = await db
      .prepare(
        `INSERT INTO restaurant_sync_runs
           (finished_at, mode, cursor_post_date, added_count, updated_count, closed_count, flagged_count, summary_json)
         VALUES (datetime('now'), ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        mode,
        cursorPostDate,
        added.length,
        updatedCount + reviewsUpdated.length,
        closed.length,
        flagged.length,
        summaryJson,
      )
      .run();
    runId = Number(runRes.meta?.last_row_id ?? 0) || null;
  }

  return {
    ok: true,
    runId,
    addedCount: added.length,
    updatedCount,
    reviewsUpdatedCount: reviewsUpdated.length,
    reviewsSkippedInvalid,
    closedCount: closed.length,
    flaggedCount: flagged.length,
    added,
    reviewsUpdated,
    closed,
    flagged,
    skippedLocked,
  };
}

export async function setRestaurantClosedStatus(
  db: D1Database,
  restaurantId: number,
  input: { isClosed: boolean; reason?: string; sourceUrl?: string | null; lock?: boolean },
): Promise<RestaurantRow> {
  const existing = await db.prepare('SELECT * FROM restaurants WHERE id = ?').bind(restaurantId).first<RestaurantRow>();
  if (!existing) throw new Error('Restaurant not found');

  const todayStr = getCentralDateStr(new Date(), 'America/Chicago');
  const lockVal = input.lock === false ? 0 : 1;

  if (input.isClosed) {
    const reason = (input.reason || existing.closed_reason || 'Marked closed by admin').trim();
    const srcUrl = input.sourceUrl !== undefined ? input.sourceUrl : existing.closed_source_url ?? null;
    await db
      .prepare(
        `UPDATE restaurants
         SET is_closed = 1,
             closed_at = COALESCE(closed_at, ?),
             closed_reason = ?,
             closed_source_url = ?,
             status_locked = ?
         WHERE id = ?`,
      )
      .bind(todayStr, reason, srcUrl, lockVal, restaurantId)
      .run();
    await db
      .prepare(
        `UPDATE restaurant_closing_flags
         SET status = 'confirmed_closed', resolved_at = datetime('now')
         WHERE restaurant_id = ? AND status = 'pending'`,
      )
      .bind(restaurantId)
      .run();
  } else {
    await db
      .prepare(
        `UPDATE restaurants
         SET is_closed = 0,
             closed_at = NULL,
             closed_reason = '',
             closed_source_url = NULL,
             status_locked = ?
         WHERE id = ?`,
      )
      .bind(lockVal, restaurantId)
      .run();
    await db
      .prepare(
        `UPDATE restaurant_closing_flags
         SET status = 'dismissed', resolved_at = datetime('now')
         WHERE restaurant_id = ? AND status = 'pending'`,
      )
      .bind(restaurantId)
      .run();
  }

  return (await db.prepare('SELECT * FROM restaurants WHERE id = ?').bind(restaurantId).first<RestaurantRow>())!;
}

export async function resolveClosingFlag(
  db: D1Database,
  flagId: number,
  action: 'confirm_closed' | 'dismiss',
) {
  const flag = await db
    .prepare('SELECT * FROM restaurant_closing_flags WHERE id = ?')
    .bind(flagId)
    .first<RestaurantClosingFlagRow>();
  if (!flag) throw new Error('Closing flag not found');

  if (action === 'confirm_closed') {
    const restaurant = await setRestaurantClosedStatus(db, flag.restaurant_id, {
      isClosed: true,
      reason: flag.post_title,
      sourceUrl: flag.post_url,
      lock: true,
    });
    await db
      .prepare(
        `UPDATE restaurant_closing_flags
         SET status = 'confirmed_closed', resolved_at = datetime('now')
         WHERE id = ?`,
      )
      .bind(flagId)
      .run();
    return { action, flagId, restaurant };
  }

  await db
    .prepare(
      `UPDATE restaurant_closing_flags
       SET status = 'dismissed', resolved_at = datetime('now')
       WHERE id = ?`,
    )
    .bind(flagId)
    .run();
  const restaurant = await db.prepare('SELECT * FROM restaurants WHERE id = ?').bind(flag.restaurant_id).first<RestaurantRow>();
  return { action, flagId, restaurant };
}

export async function backfillDinnerPlace(
  db: D1Database,
  dinnerId: number,
  restaurantId: number,
  timeZone = 'America/Chicago',
): Promise<{ dinner: DinnerRow; restaurant: RestaurantRow }> {
  const dinner = await db.prepare('SELECT * FROM dinners WHERE id = ?').bind(dinnerId).first<DinnerRow>();
  if (!dinner) throw new Error('Dinner not found');
  if (dinner.status === 'cancelled') throw new Error('This night has been cancelled');
  if (dinner.status !== 'completed') {
    throw new Error('Only completed dinners can be backfilled; use pick-place for upcoming weeks');
  }

  const restaurant = await db.prepare('SELECT * FROM restaurants WHERE id = ?').bind(restaurantId).first<RestaurantRow>();
  if (!restaurant) throw new Error('Restaurant not found');

  const todayStr = getCentralDateStr(new Date(), timeZone);
  const prevRestaurantId = dinner.restaurant_id;
  const hadPrevious = prevRestaurantId !== null;
  await db
    .prepare(
      `UPDATE dinners
       SET restaurant_id = ?,
           raw_location = CASE WHEN raw_location = '' THEN ? ELSE raw_location END,
           chosen_via = CASE WHEN chosen_via = 'seed' THEN 'backfill' ELSE chosen_via END,
           updated_at = datetime('now')
       WHERE id = ?`,
    )
    .bind(restaurant.id, restaurant.address || restaurant.name, dinnerId)
    .run();

  if (!hadPrevious || prevRestaurantId !== restaurant.id) {
    if (dinner.dinner_date <= todayStr) {
      await db
        .prepare(
          `UPDATE restaurants
           SET visit_count = visit_count + 1,
               last_visited = CASE WHEN last_visited IS NULL OR last_visited < ? THEN ? ELSE last_visited END
           WHERE id = ?`,
        )
        .bind(dinner.dinner_date, dinner.dinner_date, restaurant.id)
        .run();
    } else {
      await db
        .prepare('UPDATE restaurants SET visit_count = visit_count + 1 WHERE id = ?')
        .bind(restaurant.id)
        .run();
    }
  }

  if (hadPrevious && prevRestaurantId !== null && prevRestaurantId !== restaurant.id) {
    await db
      .prepare(
        `UPDATE restaurants
         SET visit_count = MAX(0, visit_count - 1),
             last_visited = CASE
               WHEN last_visited = ? THEN (
                 SELECT MAX(d.dinner_date)
                 FROM dinners d
                 WHERE d.restaurant_id = restaurants.id AND d.status = 'completed' AND d.dinner_date <= ?
               )
               ELSE last_visited
             END
         WHERE id = ?`,
      )
      .bind(dinner.dinner_date, todayStr, prevRestaurantId)
      .run();
  }

  await db.prepare('UPDATE ratings SET restaurant_id = ? WHERE dinner_id = ?')
    .bind(restaurant.id, dinnerId)
    .run();
  await db.prepare('UPDATE meal_photos SET restaurant_id = ? WHERE dinner_id = ?')
    .bind(restaurant.id, dinnerId)
    .run();
  await recalcRestaurantAvgRating(db, restaurant.id);
  if (prevRestaurantId && prevRestaurantId !== restaurant.id) {
    await recalcRestaurantAvgRating(db, prevRestaurantId);
  }

  return {
    dinner: (await db.prepare('SELECT * FROM dinners WHERE id = ?').bind(dinnerId).first<DinnerRow>())!,
    restaurant: (await db.prepare('SELECT * FROM restaurants WHERE id = ?').bind(restaurant.id).first<RestaurantRow>())!,
  };
}

export const MAX_MEAL_PHOTO_BYTES = 600 * 1024;
export const MAX_PHOTOS_PER_USER_DINNER = 12;

export const ALLOWED_PHOTO_MIMES = new Set<AllowedPhotoMime>([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

export function base64ToUint8(b64: string): Uint8Array {
  const cleaned = b64.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  if (!cleaned || !/^[A-Za-z0-9+/]*={0,2}$/.test(cleaned)) {
    throw new Error('Invalid base64 image data');
  }
  const padded = cleaned.length % 4 === 0 ? cleaned : cleaned + '='.repeat(4 - (cleaned.length % 4));
  let binary = '';
  try {
    binary = atob(padded);
  } catch {
    throw new Error('Invalid base64 image data');
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 8192;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const end = Math.min(bytes.length, i + chunkSize);
    let chunk = '';
    for (let j = i; j < end; j++) {
      chunk += String.fromCharCode(bytes[j]);
    }
    binary += chunk;
  }
  return btoa(binary);
}

export function detectImageMime(bytes: Uint8Array): AllowedPhotoMime | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return 'image/gif';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

export function parsePhotoDataInput(imageData: string): {
  mimeType: AllowedPhotoMime;
  bytes: Uint8Array;
  canonicalBase64: string;
  byteSize: number;
} {
  const trimmed = imageData.trim();
  if (!trimmed) {
    throw new Error('Image data is required');
  }
  let rawB64 = trimmed;
  if (trimmed.startsWith('data:')) {
    const commaIdx = trimmed.indexOf(',');
    if (commaIdx < 0) {
      throw new Error('Invalid image data URL');
    }
    const header = trimmed.slice(5, commaIdx).toLowerCase();
    if (!header.includes(';base64')) {
      throw new Error('Image data URL must be base64 encoded');
    }
    rawB64 = trimmed.slice(commaIdx + 1).trim();
  }
  const maxB64Len = Math.ceil((MAX_MEAL_PHOTO_BYTES * 4) / 3) + 64;
  if (rawB64.replace(/\s+/g, '').length > maxB64Len) {
    throw new Error('Photo is too large (max 600 KB). Try choosing a smaller photo.');
  }
  const bytes = base64ToUint8(rawB64);
  if (bytes.byteLength === 0) {
    throw new Error('Uploaded photo is empty');
  }
  if (bytes.byteLength > MAX_MEAL_PHOTO_BYTES) {
    throw new Error('Photo is too large (max 600 KB). Try choosing a smaller photo.');
  }
  const mimeType = detectImageMime(bytes);
  if (!mimeType || !ALLOWED_PHOTO_MIMES.has(mimeType)) {
    throw new Error('Unsupported image format. Please upload a JPEG, PNG, WebP, or GIF photo.');
  }
  return {
    mimeType,
    bytes,
    canonicalBase64: uint8ToBase64(bytes),
    byteSize: bytes.byteLength,
  };
}

interface RawMealPhotoSelect {
  id: number;
  dinner_id: number;
  restaurant_id: number | null;
  user_slug: string;
  user_name: string | null;
  dish: string;
  appetizer: string;
  caption: string;
  mime_type: string;
  width: number | null;
  height: number | null;
  byte_size: number;
  created_at: string;
  dinner_date?: string;
  day_of_week?: string;
  host_label?: string;
  restaurant_name?: string | null;
}

function mapMealPhotoRow(row: RawMealPhotoSelect): MealPhotoViewRow {
  const id = Number(row.id);
  const mimeType = ALLOWED_PHOTO_MIMES.has(row.mime_type as AllowedPhotoMime)
    ? (row.mime_type as AllowedPhotoMime)
    : 'image/jpeg';
  return {
    id,
    dinner_id: Number(row.dinner_id),
    restaurant_id: row.restaurant_id !== null && row.restaurant_id !== undefined ? Number(row.restaurant_id) : null,
    user_slug: row.user_slug,
    user_name: row.user_name ?? null,
    dish: row.dish || '',
    appetizer: row.appetizer || '',
    caption: row.caption || '',
    mime_type: mimeType,
    width: row.width !== null && row.width !== undefined ? Number(row.width) : null,
    height: row.height !== null && row.height !== undefined ? Number(row.height) : null,
    byte_size: Number(row.byte_size),
    created_at: row.created_at,
    image_url: `/api/photos/${id}/image`,
    dinner_date: row.dinner_date,
    day_of_week: row.day_of_week,
    host_label: row.host_label,
    restaurant_name: row.restaurant_name,
  };
}

const MEAL_PHOTO_SELECT_SQL = `
  SELECT mp.id, mp.dinner_id, mp.restaurant_id, mp.user_slug, u.name AS user_name,
         mp.dish, mp.appetizer, mp.caption, mp.mime_type, mp.width, mp.height, mp.byte_size, mp.created_at,
         d.dinner_date, d.day_of_week, d.host_label, r.name AS restaurant_name
  FROM meal_photos mp
  LEFT JOIN users u ON u.slug = mp.user_slug
  LEFT JOIN dinners d ON d.id = mp.dinner_id
  LEFT JOIN restaurants r ON r.id = COALESCE(mp.restaurant_id, d.restaurant_id)
`;

export async function getDinnerPhotos(db: D1Database, dinnerId: number): Promise<MealPhotoViewRow[]> {
  const rows =
    (
      await db
        .prepare(`${MEAL_PHOTO_SELECT_SQL} WHERE mp.dinner_id = ? ORDER BY mp.created_at DESC, mp.id DESC`)
        .bind(dinnerId)
        .all<RawMealPhotoSelect>()
    ).results ?? [];
  return rows.map(mapMealPhotoRow);
}

export async function getPlacePhotos(db: D1Database, placeId: number, limit = 40): Promise<MealPhotoViewRow[]> {
  const safeLimit = Math.max(1, Math.min(60, Math.trunc(limit)));
  const rows =
    (
      await db
        .prepare(
          `${MEAL_PHOTO_SELECT_SQL}
           WHERE mp.restaurant_id = ?
           ORDER BY COALESCE(d.dinner_date, mp.created_at) DESC, mp.created_at DESC, mp.id DESC
           LIMIT ?`,
        )
        .bind(placeId, safeLimit)
        .all<RawMealPhotoSelect>()
    ).results ?? [];
  return rows.map(mapMealPhotoRow);
}

export async function listMealPhotos(
  db: D1Database,
  opts: { dinnerId?: number; placeId?: number; limit?: number } = {},
): Promise<MealPhotoViewRow[]> {
  if (opts.dinnerId !== undefined) {
    return getDinnerPhotos(db, opts.dinnerId);
  }
  if (opts.placeId !== undefined) {
    return getPlacePhotos(db, opts.placeId, opts.limit ?? 40);
  }
  const safeLimit = Math.max(1, Math.min(60, Math.trunc(opts.limit ?? 24)));
  const rows =
    (
      await db
        .prepare(`${MEAL_PHOTO_SELECT_SQL} ORDER BY mp.created_at DESC, mp.id DESC LIMIT ?`)
        .bind(safeLimit)
        .all<RawMealPhotoSelect>()
    ).results ?? [];
  return rows.map(mapMealPhotoRow);
}

export async function uploadMealPhoto(
  db: D1Database,
  userSlug: string,
  input: {
    dinnerId: number;
    imageData: string;
    mimeType?: string;
    dish?: string;
    appetizer?: string;
    caption?: string;
    width?: number | null;
    height?: number | null;
  },
): Promise<MealPhotoViewRow> {
  const dinner = await db
    .prepare('SELECT id, restaurant_id FROM dinners WHERE id = ?')
    .bind(input.dinnerId)
    .first<{ id: number; restaurant_id: number | null }>();
  if (!dinner) throw new Error('Dinner not found');

  const countRow = await db
    .prepare('SELECT COUNT(*) AS cnt FROM meal_photos WHERE dinner_id = ? AND user_slug = ?')
    .bind(input.dinnerId, userSlug)
    .first<{ cnt: number }>();
  if (Number(countRow?.cnt ?? 0) >= MAX_PHOTOS_PER_USER_DINNER) {
    throw new Error('Maximum of 12 photos per member for a single dinner');
  }

  const parsed = parsePhotoDataInput(input.imageData);
  const cleanDish = (input.dish ?? '').trim().slice(0, 140);
  const cleanAppetizer = (input.appetizer ?? '').trim().slice(0, 140);
  const cleanCaption = (input.caption ?? '').trim().slice(0, 300);
  const cleanWidth =
    typeof input.width === 'number' && Number.isInteger(input.width) && input.width > 0 && input.width <= 12000
      ? input.width
      : null;
  const cleanHeight =
    typeof input.height === 'number' && Number.isInteger(input.height) && input.height > 0 && input.height <= 12000
      ? input.height
      : null;

  const ins = await db
    .prepare(
      `INSERT INTO meal_photos (dinner_id, restaurant_id, user_slug, dish, appetizer, caption, mime_type, width, height, byte_size, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`,
    )
    .bind(
      input.dinnerId,
      dinner.restaurant_id ?? null,
      userSlug,
      cleanDish,
      cleanAppetizer,
      cleanCaption,
      parsed.mimeType,
      cleanWidth,
      cleanHeight,
      parsed.byteSize,
    )
    .run();

  const photoId = Number(ins.meta.last_row_id);
  try {
    await db
      .prepare('INSERT INTO meal_photo_blobs (photo_id, image_base64) VALUES (?, ?)')
      .bind(photoId, parsed.canonicalBase64)
      .run();
  } catch (err) {
    await db.prepare('DELETE FROM meal_photos WHERE id = ?').bind(photoId).run().catch(() => {});
    throw err;
  }

  const created = await db
    .prepare(`${MEAL_PHOTO_SELECT_SQL} WHERE mp.id = ?`)
    .bind(photoId)
    .first<RawMealPhotoSelect>();
  if (!created) throw new Error('Failed to load uploaded meal photo');
  return mapMealPhotoRow(created);
}

export async function getMealPhotoBinary(
  db: D1Database,
  photoId: number,
): Promise<{ id: number; mimeType: AllowedPhotoMime; bytes: Uint8Array; byteSize: number; createdAt: string } | null> {
  const row = await db
    .prepare(
      `SELECT mp.id, mp.mime_type, mp.byte_size, mp.created_at, b.image_base64
       FROM meal_photos mp
       JOIN meal_photo_blobs b ON b.photo_id = mp.id
       WHERE mp.id = ?`,
    )
    .bind(photoId)
    .first<{
      id: number;
      mime_type: string;
      byte_size: number;
      created_at: string;
      image_base64: string;
    }>();
  if (!row) return null;

  const mimeType = ALLOWED_PHOTO_MIMES.has(row.mime_type as AllowedPhotoMime)
    ? (row.mime_type as AllowedPhotoMime)
    : 'image/jpeg';
  const bytes = base64ToUint8(row.image_base64);
  return {
    id: Number(row.id),
    mimeType,
    bytes,
    byteSize: Number(row.byte_size),
    createdAt: row.created_at,
  };
}

export async function deleteMealPhoto(
  db: D1Database,
  photoId: number,
  actorSlug: string,
): Promise<{ deletedId: number; dinnerId: number; restaurantId: number | null }> {
  const row = await db
    .prepare('SELECT id, dinner_id, restaurant_id, user_slug FROM meal_photos WHERE id = ?')
    .bind(photoId)
    .first<{ id: number; dinner_id: number; restaurant_id: number | null; user_slug: string }>();
  if (!row) throw new Error('Photo not found');
  if (row.user_slug !== actorSlug) {
    throw new Error('Forbidden: you can only delete your own meal photos');
  }

  await db.prepare('DELETE FROM meal_photo_blobs WHERE photo_id = ?').bind(photoId).run();
  await db.prepare('DELETE FROM meal_photos WHERE id = ?').bind(photoId).run();

  return {
    deletedId: Number(row.id),
    dinnerId: Number(row.dinner_id),
    restaurantId: row.restaurant_id !== null && row.restaurant_id !== undefined ? Number(row.restaurant_id) : null,
  };
}

export async function getPlaceReviews(
  db: D1Database,
  placeId: number,
  currentUserSlug: string,
  timeZone = 'America/Chicago',
) {
  const todayStr = getCentralDateStr(new Date(), timeZone);
  const place = await db
    .prepare(
      `SELECT ${safeRestaurantSelectSql('r')},
              (SELECT COUNT(*) FROM ratings rt WHERE rt.restaurant_id = r.id) AS rating_count,
              (SELECT COUNT(*) FROM meal_photos mp WHERE mp.restaurant_id = r.id) AS photo_count
       FROM restaurants r
       WHERE r.id = ?`,
    )
    .bind(todayStr, todayStr, todayStr, todayStr, placeId)
    .first<RestaurantRow>();
  if (!place) throw new Error('Restaurant not found');

  const reviews = (
    await db
      .prepare(
        `SELECT rt.id, rt.dinner_id, rt.restaurant_id, rt.user_slug, u.name AS user_name,
                rt.score, rt.dish, rt.appetizer, rt.comment, rt.price, rt.rated_at,
                d.dinner_date, d.day_of_week, d.host_label
         FROM ratings rt
         LEFT JOIN users u ON u.slug = rt.user_slug
         LEFT JOIN dinners d ON d.id = rt.dinner_id
         WHERE rt.restaurant_id = ?
         ORDER BY COALESCE(d.dinner_date, rt.rated_at) DESC, rt.rated_at DESC, rt.id DESC`,
      )
      .bind(placeId)
      .all<RatingViewRow>()
  ).results ?? [];

  const visits = (
    await db
      .prepare(
        `SELECT d.id, d.week_key, d.dinner_date, d.day_of_week, d.host_slug, d.host_label, d.meal_price,
                (SELECT rt.score FROM ratings rt WHERE rt.dinner_id = d.id AND rt.user_slug = ?) AS my_score,
                (SELECT rt.price FROM ratings rt WHERE rt.dinner_id = d.id AND rt.user_slug = ?) AS my_price,
                (SELECT COUNT(*) FROM ratings rt WHERE rt.dinner_id = d.id) AS rating_count,
                (SELECT ROUND(AVG(rt.score), 2) FROM ratings rt WHERE rt.dinner_id = d.id) AS dinner_avg_rating,
                COALESCE(d.meal_price, (SELECT ROUND(AVG(rt.price), 2) FROM ratings rt WHERE rt.dinner_id = d.id AND rt.price IS NOT NULL)) AS dinner_avg_price,
                (SELECT COUNT(rt.price) FROM ratings rt WHERE rt.dinner_id = d.id AND rt.price IS NOT NULL) AS price_entry_count,
                (SELECT COUNT(*) FROM meal_photos mp WHERE mp.dinner_id = d.id) AS photo_count
         FROM dinners d
         WHERE d.restaurant_id = ? AND d.status = 'completed' AND d.dinner_date <= ?
         ORDER BY d.dinner_date DESC
         LIMIT 12`,
      )
      .bind(currentUserSlug, currentUserSlug, placeId, todayStr)
      .all()
  ).results ?? [];

  const priceRows = (
    await db
      .prepare(
        `SELECT d.id AS dinner_id, d.dinner_date, d.day_of_week, d.host_label,
                COALESCE(d.meal_price, (SELECT ROUND(AVG(rt.price), 2) FROM ratings rt WHERE rt.dinner_id = d.id AND rt.price IS NOT NULL)) AS avg_price,
                (SELECT rt.price FROM ratings rt WHERE rt.dinner_id = d.id AND rt.user_slug = ?) AS my_price,
                (SELECT COUNT(rt.price) FROM ratings rt WHERE rt.dinner_id = d.id AND rt.price IS NOT NULL) AS entry_count
         FROM dinners d
         WHERE d.restaurant_id = ? AND d.status = 'completed' AND d.dinner_date <= ?
           AND (d.meal_price IS NOT NULL OR EXISTS (SELECT 1 FROM ratings rt WHERE rt.dinner_id = d.id AND rt.price IS NOT NULL))
         ORDER BY d.dinner_date ASC`,
      )
      .bind(currentUserSlug, placeId, todayStr)
      .all<PlaceVisitPrice>()
  ).results ?? [];

  let priceStats: PlacePriceStats | null = null;
  if (priceRows.length > 0) {
    const validPrices = priceRows
      .map((r) => Number(r.avg_price))
      .filter((p) => !isNaN(p) && p > 0);
    if (validPrices.length > 0) {
      const avg_price = Math.round((validPrices.reduce((a, b) => a + b, 0) / validPrices.length) * 100) / 100;
      const min_price = Math.min(...validPrices);
      const max_price = Math.max(...validPrices);
      const totalEntries = priceRows.reduce((sum, r) => sum + (Number(r.entry_count) || (r.avg_price ? 1 : 0)), 0);
      const first = priceRows[0];
      const latest = priceRows[priceRows.length - 1];
      let price_change: number | null = null;
      let price_change_pct: number | null = null;
      if (priceRows.length >= 2 && first.avg_price > 0 && latest.avg_price > 0) {
        price_change = Math.round((latest.avg_price - first.avg_price) * 100) / 100;
        price_change_pct = Math.round(((latest.avg_price - first.avg_price) / first.avg_price) * 1000) / 10;
      }
      priceStats = {
        avg_price,
        min_price,
        max_price,
        entry_count: totalEntries,
        visit_count: priceRows.length,
        history: priceRows,
        first_price: first.avg_price,
        first_date: first.dinner_date,
        latest_price: latest.avg_price,
        latest_date: latest.dinner_date,
        price_change,
        price_change_pct,
      };
      place.avg_meal_price = avg_price;
      place.price_stats = priceStats;
    }
  }

  const photos = await getPlacePhotos(db, placeId, 40);

  return { place, reviews, visits, photos, priceStats };
}

export async function getDinnerReviews(db: D1Database, dinnerId: number) {
  const dinner = await db
    .prepare(
      `SELECT d.id, d.week_key, d.dinner_date, d.day_of_week, d.host_slug, d.host_label,
              d.restaurant_id, d.raw_location, d.meal_price,
              COALESCE(d.meal_price, (SELECT ROUND(AVG(rt.price), 2) FROM ratings rt WHERE rt.dinner_id = d.id AND rt.price IS NOT NULL)) AS dinner_avg_price,
              (SELECT COUNT(rt.price) FROM ratings rt WHERE rt.dinner_id = d.id AND rt.price IS NOT NULL) AS price_entry_count,
              r.name AS restaurant_name, r.address AS restaurant_address, r.avg_rating AS restaurant_avg_rating
       FROM dinners d
       LEFT JOIN restaurants r ON r.id = d.restaurant_id
       WHERE d.id = ?`,
    )
    .bind(dinnerId)
    .first();
  if (!dinner) throw new Error('Dinner not found');

  const reviews = (
    await db
      .prepare(
        `SELECT rt.id, rt.dinner_id, rt.restaurant_id, rt.user_slug, u.name AS user_name,
                rt.score, rt.dish, rt.appetizer, rt.comment, rt.price, rt.rated_at
         FROM ratings rt
         LEFT JOIN users u ON u.slug = rt.user_slug
         WHERE rt.dinner_id = ?
         ORDER BY rt.rated_at DESC, rt.id DESC`,
      )
      .bind(dinnerId)
      .all<RatingViewRow>()
  ).results ?? [];

  const photos = await getDinnerPhotos(db, dinnerId);

  return { dinner, reviews, photos };
}

async function signStandardWebhook(secret: string, msgId: string, timestamp: string, payload: string): Promise<string> {
  const b64 = secret.replace(/^whsec_/, '');
  const raw = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${msgId}.${timestamp}.${payload}`));
  const b64Sig = btoa(String.fromCharCode(...new Uint8Array(sig)));
  return `v1,${b64Sig}`;
}

export const HARASSMENT_OR_ABUSIVE_PATTERNS: RegExp[] = [
  // Homophobic remarks, slurs, or targeting individuals with sexual orientation insults/pranks
  /\b(tell\s+[a-z0-9_-]+\s+(that\s+)?(he|she|they)?\s*(is|are|was|were|'s|'re)?\s*gay)\b/i,
  /\b([a-z0-9_-]+|he|she|they)\s*(is|are|was|were|'s|'re)\s+gay\b/i,
  /\b(that'?s\s+(so\s+)?gay|no\s+homo)\b/i,
  /\b(fag|faggot[s]?|homo[s]?|dyke[s]?|trann(y|ies))\b/i,
  // Hate speech, severe harassment, threats
  /\b(kill\s+(your|him|her|them)self|kys)\b/i,
  /\b(retard(ed)?|cunt[s]?|nigger[s]?|nigga[s]?|chink[s]?|spic[s]?|kike[s]?)\b/i,
  // Targeted harassment / demeaning member pranks
  /\btell\s+[a-z0-9_-]+\s+(he|she|they)\s*(is|are|'s|'re)\s*(a\s+)?(bitch|loser|idiot|stupid|fat|ugly|worthless)\b/i,
];

export function checkDeterministicHarassment(text: string): { harassment: boolean; matched?: string } {
  for (const pattern of HARASSMENT_OR_ABUSIVE_PATTERNS) {
    const match = text.match(pattern);
    if (match) {
      return { harassment: true, matched: match[0] };
    }
  }
  return { harassment: false };
}

export const OFF_TOPIC_RELEVANCE_PATTERNS: RegExp[] = [
  /\b(nfl|nba|mlb|nhl|fifa|uefa|premier\s+league|formula\s*1|f1|nascar|wnba|pga)\b/i,
  /\b(touchdown|quarterback|super\s*bowl|world\s*cup|playoffs?|box\s*scores?|sports?\s*scores?|sports?\s*betting|fantasy\s*football|fantasy\s*league)\b/i,
  /\b(crypto(currency)?|bitcoin|btc|ethereum|eth|solana|doge(coin)?|memecoin|nft[s]?)\b/i,
  /\b(stock\s*ticker|stock\s*prices?|nasdaq|dow\s*jones|s&p\s*500|tradingview|forex)\b/i,
  /\b(weather\s*forecast|weather\s*radar|7-day\s*forecast|hurricane\s*tracker)\b/i,
  /\b(flight\s*tracker|airline\s*status|boarding\s*pass|tsa\s*precheck)\b/i,
  /\b(uber\s*eats|doordash|grubhub|postmates|instacart)\b/i,
];

export function checkDeterministicOffTopic(text: string): { offTopic: boolean; matched?: string } {
  for (const pattern of OFF_TOPIC_RELEVANCE_PATTERNS) {
    const match = text.match(pattern);
    if (match) {
      return { offTopic: true, matched: match[0] };
    }
  }
  return { offTopic: false };
}

export async function assertIssueRelevance(
  env: Env,
  report: {
    title: string;
    description: string;
    category?: string;
    pageContext?: string;
  },
): Promise<void> {
  const combinedText = `${report.title} ${report.description} ${report.pageContext || ''}`;

  // 1. Fast deterministic harassment / abusive content rejection
  const harassmentCheck = checkDeterministicHarassment(combinedText);
  if (harassmentCheck.harassment) {
    throw new Error(
      `Issue rejected: Request violates community guardrails (contains harassment, personal attack, or derogatory language: "${harassmentCheck.matched}").`,
    );
  }

  // 2. Fast deterministic heuristic rejection
  const fastCheck = checkDeterministicOffTopic(combinedText);
  if (fastCheck.offTopic) {
    throw new Error(
      `Issue rejected: Request appears unrelated to Man Night Dinner Club (matched off-topic term: "${fastCheck.matched}"). Issues must relate directly to dinners, restaurants, host rotation, ratings, beers/appetizers, notifications, or app bugs.`,
    );
  }

  // 3. Cloudflare Workers AI classification (when AI binding is present)
  if (env.AI) {
    try {
      const systemPrompt = `You are a strict safety, content moderation, and relevance guardrail classifier for "Man Night Dinner Club", a private web application used by a close crew to track weekly dinners.
The application ONLY covers:
- Weekly dinner scheduling, Tuesday vs Wednesday voting, and attendance / RSVPs / extra guests.
- Restaurant directory, place suggestions, place voting/polls, maps, addresses, and history.
- Host rotation queue, King of Hosting, Crown of Shame, and sellout tracking.
- Reviews, star ratings, meal prices, beer tracking, appetizer tracking, and meal photos.
- App functionality, notifications (Web Push), Google Calendar syncing, and bug reports.

YOU MUST REJECT:
1. Harassment, personal attacks, insults, bullying, derogatory remarks, hate speech, homophobic slurs/jokes, or targeting any club member or person (e.g. calling a member gay, insults, demeaning jokes, abusive or discriminatory language).
2. Unrelated topics (such as live sports scores, fantasy leagues, stock/crypto prices, weather, ride sharing, generic chatbots, or unrelated external tools/games).

Respond ONLY with valid JSON in this exact structure:
{"relevant": true}
or
{"relevant": false, "reason": "<brief explanation under 25 words>"}`;

      const userContent = `Title: ${report.title}\nCategory: ${report.category || 'bug'}\nContext: ${report.pageContext || ''}\nDescription: ${report.description}`;

      const aiResponse = (await env.AI.run('@cf/meta/llama-3.2-3b-instruct', {
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userContent },
        ],
        max_tokens: 120,
        temperature: 0.1,
      })) as { response?: string };

      if (aiResponse && typeof aiResponse.response === 'string') {
        const jsonMatch = aiResponse.response.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const parsed = JSON.parse(jsonMatch[0]) as { relevant?: boolean; reason?: string };
          if (parsed.relevant === false) {
            throw new Error(
              parsed.reason
                ? `Issue rejected: ${parsed.reason}`
                : 'Issue rejected: Request does not appear directly related to Man Night Dinner Club (dinners, restaurants, rotation, ratings, or app features).',
            );
          }
        }
      }
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('Issue rejected:')) {
        throw err;
      }
      console.warn('Workers AI relevance classification check skipped or failed:', err);
    }
  }
}

export async function createIssueReport(
  env: Env,
  reporter: UserRow,
  body: {
    title: string;
    description: string;
    category?: string;
    pageContext?: string;
    imageData?: string | null;
    mimeType?: string;
    width?: number | null;
    height?: number | null;
  },
) {
  const title = body.title.trim().slice(0, 140);
  const description = body.description.trim().slice(0, 4000);
  const category = ['bug', 'data', 'feature', 'access'].includes(body.category || '') ? body.category! : 'bug';
  const pageContext = (body.pageContext || '').trim().slice(0, 300);

  if (!title || !description) throw new Error('Title and description are required');

  await assertIssueRelevance(env, { title, description, category, pageContext });

  const screenshot = body.imageData ? parsePhotoDataInput(body.imageData) : null;
  const screenshotWidth =
    typeof body.width === 'number' && Number.isInteger(body.width) && body.width > 0 && body.width <= 12000
      ? body.width
      : null;
  const screenshotHeight =
    typeof body.height === 'number' && Number.isInteger(body.height) && body.height > 0 && body.height <= 12000
      ? body.height
      : null;

  const ins = await env.DB.prepare(
    `INSERT INTO issue_reports (reporter_slug, title, description, category, page_context)
     VALUES (?, ?, ?, ?, ?)`,
  )
    .bind(reporter.slug, title, description, category, pageContext)
    .run();

  const reportId = Number(ins.meta.last_row_id);

  if (screenshot) {
    await env.DB.prepare('INSERT INTO issue_report_screenshots (report_id, image_base64) VALUES (?, ?)')
      .bind(reportId, screenshot.canonicalBase64)
      .run();
    await env.DB.prepare(
      `UPDATE issue_reports
       SET screenshot_mime = ?, screenshot_byte_size = ?, screenshot_width = ?, screenshot_height = ?
       WHERE id = ?`,
    )
      .bind(screenshot.mimeType, screenshot.byteSize, screenshotWidth, screenshotHeight, reportId)
      .run();
  }

  let githubIssueNumber: number | null = null;
  let githubIssueUrl: string | null = null;
  let webhookStatus = env.GITHUB_TOKEN ? 'pending' : 'no_github_token';

  const isFeature = category === 'feature';
  const issueLabels = ['user-reported', category];
  if (isFeature) {
    issueLabels.push('feature-request', 'needs-review');
  } else {
    issueLabels.push('auto-fix');
  }

  if (env.GITHUB_TOKEN && env.GITHUB_REPO) {
    const screenshotUrl = `${(env.APP_URL || '').replace(/\/+$/, '')}/api/issues/${reportId}/screenshot`;

    const issueBody = [
      `Reported from **Man Night PWA** by **${reporter.name}** (\`${reporter.email}\`)`,
      pageContext ? `- **Context**: \`${pageContext}\`` : '',
      `- **Category**: \`${category}\``,
      `- **Report ID**: \`#${reportId}\``,
      screenshot ? `- **Screenshot**: \`${screenshotUrl}\` (Cloudflare Access protected — fetch with the service token)` : '',
      '',
      '### Details',
      description,
      '',
      '---',
      isFeature ? '_Submitted as a feature request for review._' : '_Labeled `auto-fix` for OpenBot Man Night Desk._',
    ]
      .filter(Boolean)
      .join('\n');

    const ghResp = await fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/issues`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'man-night-worker/1.0',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      body: JSON.stringify({
        title: `[App Report] ${title}`,
        body: issueBody,
        labels: issueLabels,
      }),
    });

    if (ghResp.ok) {
      const ghData = (await ghResp.json()) as { number: number; html_url: string };
      githubIssueNumber = ghData.number;
      githubIssueUrl = ghData.html_url;
      webhookStatus = 'github_created';
    } else {
      webhookStatus = `github_err_${ghResp.status}`;
    }
  }

  if (env.OPENBOT_WEBHOOK_URL && githubIssueNumber) {
    const nowIso = new Date().toISOString();
    const eventData = {
      event: 'man_night.issue_reported',
      repo: env.GITHUB_REPO,
      issue_number: githubIssueNumber,
      issue_url: githubIssueUrl,
      title,
      category,
      labels: issueLabels,
      requires_approval: isFeature,
      reporter: reporter.slug,
      page_context: pageContext,
    };
    const payload = JSON.stringify({
      type: 'man_night.issue_reported',
      occurredAt: nowIso,
      timestamp: nowIso,
      data: eventData,
      ...eventData,
    });
    const msgId = `msg_${crypto.randomUUID()}`;
    const ts = Math.floor(Date.now() / 1000).toString();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (env.OPENBOT_WEBHOOK_SECRET) {
      headers['webhook-id'] = msgId;
      headers['webhook-timestamp'] = ts;
      headers['webhook-signature'] = await signStandardWebhook(env.OPENBOT_WEBHOOK_SECRET, msgId, ts, payload);
    }
    try {
      const whResp = await fetch(env.OPENBOT_WEBHOOK_URL, { method: 'POST', headers, body: payload });
      if (whResp.ok) webhookStatus = 'github_and_openbot_notified';
    } catch {
      // OpenBot webhook retry or manual issue check will still pick up the labeled GitHub issue
    }
  }

  await env.DB.prepare(
    'UPDATE issue_reports SET github_issue_number = ?, github_issue_url = ?, webhook_status = ? WHERE id = ?',
  )
    .bind(githubIssueNumber, githubIssueUrl, webhookStatus, reportId)
    .run();

  return {
    id: reportId,
    title,
    category,
    requires_approval: isFeature,
    github_issue_number: githubIssueNumber,
    github_issue_url: githubIssueUrl,
    webhook_status: webhookStatus,
  };
}

export const MAX_BEERS_LISTED = 200;

interface RawBeerSelect {
  id: number;
  user_slug: string;
  user_name: string | null;
  name: string;
  brewery: string;
  style: string;
  purchased_where: string;
  rating: number | null;
  notes: string;
  created_at: string;
  updated_at: string;
  has_photo: number;
}

function mapBeerRow(row: RawBeerSelect): BeerViewRow {
  const id = Number(row.id);
  const hasPhoto = Number(row.has_photo) === 1;
  return {
    id,
    user_slug: row.user_slug,
    user_name: row.user_name ?? null,
    name: row.name,
    brewery: row.brewery || '',
    style: row.style || '',
    purchased_where: row.purchased_where || '',
    rating: row.rating !== null && row.rating !== undefined ? Number(row.rating) : null,
    notes: row.notes || '',
    created_at: row.created_at,
    updated_at: row.updated_at,
    has_photo: hasPhoto,
    image_url: hasPhoto ? `/api/beers/${id}/image` : null,
  };
}

const BEER_SELECT_SQL = `
  SELECT b.id, b.user_slug, u.name AS user_name, b.name, b.brewery, b.style, b.purchased_where,
         b.rating, b.notes, b.created_at, b.updated_at,
         CASE WHEN bp.beer_id IS NULL THEN 0 ELSE 1 END AS has_photo
  FROM beers b
  LEFT JOIN users u ON u.slug = b.user_slug
  LEFT JOIN beer_photos bp ON bp.beer_id = b.id
`;

function cleanBeerText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function normalizeBeerRating(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 5) {
    throw new Error('Beer rating must be a whole number from 1 to 5');
  }
  return n;
}

function cleanImageDimension(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 12000 ? value : null;
}

export async function listBeers(
  db: D1Database,
  opts: { q?: string; userSlug?: string; sort?: string; limit?: number } = {},
): Promise<BeerListPayload> {
  const where: string[] = [];
  const binds: unknown[] = [];
  const q = (opts.q ?? '').trim().toLowerCase();
  if (q) {
    const pat = `%${q}%`;
    where.push(
      `(LOWER(b.name) LIKE ? OR LOWER(b.brewery) LIKE ? OR LOWER(b.style) LIKE ?
        OR LOWER(b.purchased_where) LIKE ? OR LOWER(b.notes) LIKE ? OR LOWER(COALESCE(u.name, b.user_slug)) LIKE ?)`,
    );
    binds.push(pat, pat, pat, pat, pat, pat);
  }
  if (opts.userSlug) {
    where.push('b.user_slug = ?');
    binds.push(opts.userSlug);
  }
  const sortSql =
    opts.sort === 'rating'
      ? 'b.rating IS NULL ASC, b.rating DESC, b.created_at DESC, b.id DESC'
      : opts.sort === 'name'
        ? 'b.name COLLATE NOCASE ASC, b.id DESC'
        : 'b.created_at DESC, b.id DESC';
  const rawLimit = Number(opts.limit ?? MAX_BEERS_LISTED);
  const limit = Number.isFinite(rawLimit)
    ? Math.max(1, Math.min(MAX_BEERS_LISTED, Math.trunc(rawLimit)))
    : MAX_BEERS_LISTED;

  const rows =
    (
      await db
        .prepare(`${BEER_SELECT_SQL} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY ${sortSql} LIMIT ?`)
        .bind(...binds, limit)
        .all<RawBeerSelect>()
    ).results ?? [];

  const statsRow = await db
    .prepare(
      `SELECT COUNT(*) AS total,
              ROUND(AVG(rating), 2) AS avg_rating,
              COUNT(DISTINCT CASE WHEN TRIM(brewery) != '' THEN LOWER(TRIM(brewery)) END) AS breweries,
              COUNT(DISTINCT CASE WHEN TRIM(style) != '' THEN LOWER(TRIM(style)) END) AS styles
       FROM beers`,
    )
    .first<{ total: number; avg_rating: number | null; breweries: number; styles: number }>();

  const stats: BeerStats = {
    total: Number(statsRow?.total ?? 0),
    avg_rating:
      statsRow?.avg_rating !== null && statsRow?.avg_rating !== undefined ? Number(statsRow.avg_rating) : null,
    breweries: Number(statsRow?.breweries ?? 0),
    styles: Number(statsRow?.styles ?? 0),
  };

  const beers = rows.map(mapBeerRow);
  return { beers, total: beers.length, stats };
}

async function loadBeerRow(db: D1Database, beerId: number): Promise<BeerViewRow> {
  const row = await db.prepare(`${BEER_SELECT_SQL} WHERE b.id = ?`).bind(beerId).first<RawBeerSelect>();
  if (!row) throw new Error('Beer not found');
  return mapBeerRow(row);
}

export interface BeerInput {
  name?: string;
  brewery?: string;
  style?: string;
  purchasedWhere?: string;
  rating?: number | string | null;
  notes?: string;
  imageData?: string | null;
  width?: number | null;
  height?: number | null;
}

export async function createBeer(db: D1Database, userSlug: string, input: BeerInput): Promise<BeerViewRow> {
  const name = cleanBeerText(input.name, 120);
  if (!name) throw new Error('Beer name is required');
  const brewery = cleanBeerText(input.brewery, 120);
  const style = cleanBeerText(input.style, 120);
  const purchasedWhere = cleanBeerText(input.purchasedWhere, 120);
  const notes = cleanBeerText(input.notes, 600);
  const rating = normalizeBeerRating(input.rating);
  const photo = input.imageData ? parsePhotoDataInput(input.imageData) : null;

  const ins = await db
    .prepare(
      `INSERT INTO beers (user_slug, name, brewery, style, purchased_where, rating, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`,
    )
    .bind(userSlug, name, brewery, style, purchasedWhere, rating, notes)
    .run();

  const beerId = Number(ins.meta.last_row_id);
  if (photo) {
    try {
      await db
        .prepare(
          `INSERT INTO beer_photos (beer_id, mime_type, width, height, byte_size, image_base64)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          beerId,
          photo.mimeType,
          cleanImageDimension(input.width),
          cleanImageDimension(input.height),
          photo.byteSize,
          photo.canonicalBase64,
        )
        .run();
    } catch (err) {
      await db.prepare('DELETE FROM beers WHERE id = ?').bind(beerId).run().catch(() => {});
      throw err;
    }
  }

  return loadBeerRow(db, beerId);
}

export async function updateBeer(
  db: D1Database,
  beerId: number,
  userSlug: string,
  input: BeerInput,
): Promise<BeerViewRow> {
  const existing = await db
    .prepare('SELECT id, user_slug FROM beers WHERE id = ?')
    .bind(beerId)
    .first<{ id: number; user_slug: string }>();
  if (!existing) throw new Error('Beer not found');
  if (existing.user_slug !== userSlug) throw new Error('Forbidden: you can only edit your own beers');

  const name = cleanBeerText(input.name, 120);
  if (!name) throw new Error('Beer name is required');
  const brewery = cleanBeerText(input.brewery, 120);
  const style = cleanBeerText(input.style, 120);
  const purchasedWhere = cleanBeerText(input.purchasedWhere, 120);
  const notes = cleanBeerText(input.notes, 600);
  const rating = normalizeBeerRating(input.rating);
  const photo = input.imageData ? parsePhotoDataInput(input.imageData) : null;

  await db
    .prepare(
      `UPDATE beers
       SET name = ?, brewery = ?, style = ?, purchased_where = ?, rating = ?, notes = ?, updated_at = datetime('now')
       WHERE id = ?`,
    )
    .bind(name, brewery, style, purchasedWhere, rating, notes, beerId)
    .run();

  if (photo) {
    await db
      .prepare(
        `INSERT INTO beer_photos (beer_id, mime_type, width, height, byte_size, image_base64)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(beer_id) DO UPDATE SET
           mime_type = excluded.mime_type,
           width = excluded.width,
           height = excluded.height,
           byte_size = excluded.byte_size,
           image_base64 = excluded.image_base64`,
      )
      .bind(
        beerId,
        photo.mimeType,
        cleanImageDimension(input.width),
        cleanImageDimension(input.height),
        photo.byteSize,
        photo.canonicalBase64,
      )
      .run();
  }

  return loadBeerRow(db, beerId);
}

export async function deleteBeer(
  db: D1Database,
  beerId: number,
  userSlug: string,
): Promise<{ deleted: true; id: number }> {
  const existing = await db
    .prepare('SELECT id, user_slug FROM beers WHERE id = ?')
    .bind(beerId)
    .first<{ id: number; user_slug: string }>();
  if (!existing) throw new Error('Beer not found');
  if (existing.user_slug !== userSlug) throw new Error('Forbidden: you can only delete your own beers');
  await db.prepare('DELETE FROM beers WHERE id = ?').bind(beerId).run();
  return { deleted: true, id: beerId };
}

export async function getBeerPhotoBinary(
  db: D1Database,
  beerId: number,
): Promise<{ id: number; mimeType: AllowedPhotoMime; bytes: Uint8Array; byteSize: number } | null> {
  const row = await db
    .prepare(
      `SELECT bp.beer_id, bp.mime_type, bp.byte_size, bp.image_base64
       FROM beer_photos bp
       WHERE bp.beer_id = ?`,
    )
    .bind(beerId)
    .first<{ beer_id: number; mime_type: string; byte_size: number; image_base64: string }>();
  if (!row) return null;
  const mimeType = ALLOWED_PHOTO_MIMES.has(row.mime_type as AllowedPhotoMime)
    ? (row.mime_type as AllowedPhotoMime)
    : 'image/jpeg';
  return {
    id: Number(row.beer_id),
    mimeType,
    bytes: base64ToUint8(row.image_base64),
    byteSize: Number(row.byte_size),
  };
}

export async function getIssueReportScreenshot(
  db: D1Database,
  reportId: number,
): Promise<{ id: number; mimeType: AllowedPhotoMime; bytes: Uint8Array; byteSize: number } | null> {
  const row = await db
    .prepare(
      `SELECT ir.id, ir.screenshot_mime, ir.screenshot_byte_size, s.image_base64
       FROM issue_reports ir
       JOIN issue_report_screenshots s ON s.report_id = ir.id
       WHERE ir.id = ?`,
    )
    .bind(reportId)
    .first<{ id: number; screenshot_mime: string | null; screenshot_byte_size: number | null; image_base64: string }>();
  if (!row) return null;
  const mimeType = ALLOWED_PHOTO_MIMES.has(row.screenshot_mime as AllowedPhotoMime)
    ? (row.screenshot_mime as AllowedPhotoMime)
    : 'image/jpeg';
  return {
    id: Number(row.id),
    mimeType,
    bytes: base64ToUint8(row.image_base64),
    byteSize: Number(row.screenshot_byte_size ?? 0),
  };
}

export async function getBootstrapPayload(env: Env, currentUser: UserRow) {
  const todayStr = getCentralDateStr(new Date(), env.CLUB_TIMEZONE || 'America/Chicago');
  const active = await getActiveDinner(env.DB);
  const users = (
    await env.DB.prepare(
      `SELECT id, slug, name, avatar_class, initials, is_rotation, rotation_order,
              CASE WHEN email NOT LIKE '%@history.local' THEN 1 ELSE 0 END AS is_active
       FROM users
       ORDER BY COALESCE(rotation_order, 99), id`,
    ).all<UserRow>()
  ).results ?? [];

  let activePlace: RestaurantRow | null = null;
  let nightVotes: NightVoteViewRow[] = [];
  let noonVotes: Array<{ user_slug: string; restaurant_id: number }> = [];
  let noonCandidates: RestaurantRow[] = [];
  let rsvps: Array<{
    user_slug: string;
    user_name: string | null;
    status: string;
    eta_minutes: number | null;
    extra_guests: number;
    extra_guest_names: string;
    note: string;
    recorded_by: string | null;
    recorded_by_name: string | null;
    updated_at: string;
  }> = [];
  let headcount: Awaited<ReturnType<typeof computeDinnerHeadcount>> | null = null;
  let ratings: Array<{ user_slug: string; score: number; dish: string; appetizer?: string; comment: string; price?: number | null }> = [];
  let activePhotos: MealPhotoViewRow[] = [];
  let activeComments: DinnerCommentViewRow[] = [];

  if (active) {
    if (active.restaurant_id) {
      activePlace = await env.DB.prepare(
        `SELECT ${safeRestaurantSelectSql('r')},
                (SELECT COUNT(*) FROM ratings rt WHERE rt.restaurant_id = r.id) AS rating_count,
                (SELECT COUNT(*) FROM meal_photos mp WHERE mp.restaurant_id = r.id) AS photo_count
         FROM restaurants r
         WHERE r.id = ?`,
      )
        .bind(todayStr, todayStr, todayStr, todayStr, active.restaurant_id)
        .first<RestaurantRow>();
    }
    nightVotes = await getNightVotesForDinner(env.DB, active.id);
    noonVotes = (await env.DB.prepare('SELECT user_slug, restaurant_id FROM noon_votes WHERE dinner_id = ?').bind(active.id).all()).results as typeof noonVotes;
    rsvps = (
      await env.DB.prepare(
        `SELECT r.user_slug, u.name AS user_name, r.status, r.eta_minutes, r.extra_guests, r.extra_guest_names, r.note,
                r.recorded_by, rb.name AS recorded_by_name, r.updated_at
         FROM rsvps r
         LEFT JOIN users u ON u.slug = r.user_slug
         LEFT JOIN users rb ON rb.slug = r.recorded_by
         WHERE r.dinner_id = ?
         ORDER BY r.updated_at ASC, r.id ASC`,
      )
        .bind(active.id)
        .all()
    ).results as typeof rsvps;
    headcount = await computeDinnerHeadcount(env.DB, active.id);
    ratings = (await env.DB.prepare('SELECT user_slug, score, dish, appetizer, comment, price FROM ratings WHERE dinner_id = ?').bind(active.id).all()).results as typeof ratings;
    activePhotos = await getDinnerPhotos(env.DB, active.id);
    activeComments = await getDinnerComments(env.DB, active.id);

    const ids = parseIdListJson(active.noon_draw_ids);
    if (ids.length > 0) {
      const candRows = (
        await env.DB.prepare(
          `SELECT ${safeRestaurantSelectSql('r')},
                  (SELECT COUNT(*) FROM ratings rt WHERE rt.restaurant_id = r.id) AS rating_count,
                  (SELECT COUNT(*) FROM meal_photos mp WHERE mp.restaurant_id = r.id) AS photo_count
           FROM restaurants r
           WHERE r.id IN (${ids.map(() => '?').join(',')})`,
        )
          .bind(todayStr, todayStr, todayStr, todayStr, ...ids)
          .all<RestaurantRow>()
      ).results ?? [];
      const candMap = new Map(candRows.map((r) => [Number(r.id), r]));
      noonCandidates = ids.map((id) => candMap.get(id)).filter((r): r is RestaurantRow => Boolean(r));
    }
  }

  const upcoming = (
    await env.DB.prepare(
      `SELECT d.*, r.name AS restaurant_name, r.address AS restaurant_address
       FROM dinners d
       LEFT JOIN restaurants r ON r.id = d.restaurant_id
       WHERE d.is_historical = 0 AND d.id != COALESCE(?, -1) AND d.dinner_date >= COALESCE(?, '2026-01-01')
       ORDER BY d.dinner_date ASC LIMIT 8`,
    )
      .bind(active?.id ?? null, active?.dinner_date ?? null)
      .all()
  ).results ?? [];

  const recentRotationOverrides = (
    await env.DB.prepare(
      `SELECT ro.id, ro.dinner_id, d.dinner_date, ro.action,
              ro.from_slug, uf.name AS from_name,
              ro.to_slug, ut.name AS to_name,
              ro.actor_slug, ua.name AS actor_name,
              ro.created_at
       FROM rotation_overrides ro
       LEFT JOIN dinners d ON d.id = ro.dinner_id
       LEFT JOIN users uf ON uf.slug = ro.from_slug
       LEFT JOIN users ut ON ut.slug = ro.to_slug
       LEFT JOIN users ua ON ua.slug = ro.actor_slug
       ORDER BY ro.created_at DESC, ro.id DESC
       LIMIT 8`,
    ).all<RotationOverrideViewRow>()
  ).results ?? [];

  const recentDinners = (
    await env.DB.prepare(
      `SELECT d.*,
              r.name AS restaurant_name,
              r.address AS restaurant_address,
              r.visit_count AS restaurant_visits,
              r.avg_rating AS restaurant_avg_rating,
              (SELECT COUNT(*) FROM ratings rt WHERE rt.dinner_id = d.id) AS rating_count,
              (SELECT ROUND(AVG(rt.score), 2) FROM ratings rt WHERE rt.dinner_id = d.id) AS dinner_avg_rating,
              COALESCE(d.meal_price, (SELECT ROUND(AVG(rt.price), 2) FROM ratings rt WHERE rt.dinner_id = d.id AND rt.price IS NOT NULL)) AS dinner_avg_price,
              (SELECT COUNT(*) FROM meal_photos mp WHERE mp.dinner_id = d.id) AS photo_count
       FROM dinners d
       LEFT JOIN restaurants r ON r.id = d.restaurant_id
       WHERE d.status = 'completed'
       ORDER BY d.dinner_date DESC LIMIT 8`,
    ).all()
  ).results ?? [];

  const lastDinnerId = (recentDinners[0] as { id?: number } | undefined)?.id ?? null;
  const lastDinnerRatings: RatingViewRow[] = lastDinnerId
    ? (
        await env.DB.prepare(
          `SELECT rt.id, rt.dinner_id, rt.restaurant_id, rt.user_slug, u.name AS user_name,
                  rt.score, rt.dish, rt.appetizer, rt.comment, rt.price, rt.rated_at
           FROM ratings rt
           LEFT JOIN users u ON u.slug = rt.user_slug
           WHERE rt.dinner_id = ?
           ORDER BY rt.rated_at DESC, rt.id DESC`,
        )
          .bind(lastDinnerId)
          .all<RatingViewRow>()
      ).results ?? []
    : [];
  const lastDinnerPhotos: MealPhotoViewRow[] = lastDinnerId ? await getDinnerPhotos(env.DB, lastDinnerId) : [];

  const counts = await env.DB.prepare(
    `SELECT
       (SELECT COUNT(*) FROM dinners WHERE status = 'completed') AS total_dinners,
       (SELECT COUNT(*) FROM restaurants WHERE visit_count >= 1) AS total_places,
       (SELECT COUNT(*) FROM restaurants WHERE visit_count = 0 AND is_closed = 0) AS untried_places,
       (SELECT COUNT(*) FROM restaurants WHERE is_closed = 1) AS closed_places,
       (SELECT COUNT(*) FROM restaurants WHERE eb_review_url IS NOT NULL) AS eb_reviewed_places,
       (SELECT COUNT(*) FROM restaurant_closing_flags WHERE status = 'pending') AS pending_closing_flags,
       (SELECT COUNT(*) FROM dinners WHERE status = 'completed' AND dinner_date >= '2025-01-01') AS recent_weeks,
       (SELECT COUNT(*) FROM dinners WHERE status = 'completed' AND dinner_date >= '2025-01-01' AND day_of_week = 'Tuesday') AS recent_tuesdays,
       (SELECT ROUND(AVG(price), 2) FROM ratings WHERE price IS NOT NULL AND price > 0) AS avg_meal_price,
       (SELECT COUNT(*) FROM ratings WHERE price IS NOT NULL AND price > 0) AS total_price_entries`,
  ).first<{
    total_dinners: number;
    total_places: number;
    untried_places: number;
    closed_places: number;
    eb_reviewed_places: number;
    pending_closing_flags: number;
    recent_weeks: number;
    recent_tuesdays: number;
    avg_meal_price: number | null;
    total_price_entries: number;
  }>();

  const latestEbReviewed =
    (await env.DB.prepare(
      `SELECT ${safeRestaurantSelectSql('r')},
              (SELECT COUNT(*) FROM ratings rt WHERE rt.restaurant_id = r.id) AS rating_count,
              (SELECT COUNT(*) FROM meal_photos mp WHERE mp.restaurant_id = r.id) AS photo_count
       FROM restaurants r
       WHERE r.is_closed = 0
         AND r.eb_review_url IS NOT NULL
         AND r.eb_review_date IS NOT NULL
       ORDER BY r.eb_review_date DESC, r.id DESC
       LIMIT 1`,
    )
      .bind(todayStr, todayStr, todayStr, todayStr)
      .first<RestaurantRow>()) ?? null;

  const hostStats = (
    await env.DB.prepare(
      `SELECT d.host_slug,
              COALESCE(u.name, MAX(d.host_label)) AS host_label,
              COUNT(*) AS hosted_count,
              MAX(d.dinner_date) AS last_hosted
       FROM dinners d
       LEFT JOIN users u ON u.slug = d.host_slug
       WHERE d.status = 'completed' AND d.host_slug IS NOT NULL
       GROUP BY d.host_slug
       ORDER BY hosted_count DESC, COALESCE(u.rotation_order, 99) ASC, host_label ASC`,
    ).all<HostStatRow>()
  ).results ?? [];

  const favRows = (
    await env.DB.prepare(
      `SELECT d.host_slug,
              d.restaurant_id,
              r.name AS restaurant_name,
              COUNT(*) AS times_picked,
              MAX(d.dinner_date) AS last_picked
       FROM dinners d
       JOIN restaurants r ON r.id = d.restaurant_id
       WHERE d.status = 'completed' AND d.host_slug IS NOT NULL AND d.restaurant_id IS NOT NULL
       GROUP BY d.host_slug, d.restaurant_id
       ORDER BY d.host_slug, times_picked DESC, last_picked DESC`,
    ).all<{ host_slug: string; restaurant_id: number; restaurant_name: string; times_picked: number; last_picked: string }>()
  ).results ?? [];

  const favMap = new Map<string, HostFavoritePlace>();
  for (const row of favRows) {
    if (!favMap.has(row.host_slug)) {
      favMap.set(row.host_slug, {
        restaurant_id: row.restaurant_id,
        restaurant_name: row.restaurant_name,
        times_picked: row.times_picked,
        last_picked: row.last_picked,
      });
    }
  }

  for (const h of hostStats) {
    h.favorite_place = favMap.get(h.host_slug) ?? null;
  }

  const activeId = active?.id ?? -1;

  const selloutStats = (
    await env.DB.prepare(
      `SELECT u.slug AS user_slug,
              u.name AS user_name,
              u.avatar_class,
              u.initials,
              u.is_rotation,
              COUNT(CASE WHEN d.id IS NOT NULL AND rv.status = 'out' THEN 1 END) AS sellout_count,
              COUNT(CASE WHEN d.id IS NOT NULL AND rv.status IN ('in', 'late') THEN 1 END) AS attended_count,
              MAX(CASE WHEN d.id IS NOT NULL AND rv.status = 'out' THEN d.dinner_date END) AS last_sellout_date,
              (
                SELECT rv2.note
                FROM rsvps rv2
                JOIN dinners d2 ON d2.id = rv2.dinner_id
                WHERE rv2.user_slug = u.slug
                  AND rv2.status = 'out'
                  AND d2.is_historical = 0
                  AND d2.status != 'cancelled'
                  AND (d2.status != 'scheduled' OR d2.id = ?)
                ORDER BY d2.dinner_date DESC, rv2.updated_at DESC
                LIMIT 1
              ) AS last_sellout_note
       FROM users u
       LEFT JOIN rsvps rv ON rv.user_slug = u.slug
       LEFT JOIN dinners d
         ON d.id = rv.dinner_id
        AND d.is_historical = 0
        AND d.status != 'cancelled'
        AND (d.status != 'scheduled' OR d.id = ?)
       WHERE u.email NOT LIKE '%@history.local'
         AND (u.is_rotation = 1 OR EXISTS (
           SELECT 1 FROM rsvps rv3
           JOIN dinners d3 ON d3.id = rv3.dinner_id
           WHERE rv3.user_slug = u.slug
             AND rv3.status = 'out'
             AND d3.is_historical = 0
             AND d3.status != 'cancelled'
             AND (d3.status != 'scheduled' OR d3.id = ?)
         ))
       GROUP BY u.id
       ORDER BY sellout_count DESC,
                last_sellout_date DESC,
                COALESCE(u.rotation_order, 99) ASC,
                u.id ASC`,
    )
      .bind(activeId, activeId, activeId)
      .all<SelloutStatRow>()
  ).results ?? [];

  const recentSellouts = (
    await env.DB.prepare(
      `SELECT rv.dinner_id, d.week_key, d.dinner_date, d.day_of_week, d.host_label,
              r.name AS restaurant_name,
              rv.user_slug, COALESCE(u.name, rv.user_slug) AS user_name,
              rv.note, rv.recorded_by, rv.updated_at
       FROM rsvps rv
       JOIN dinners d ON d.id = rv.dinner_id
       LEFT JOIN users u ON u.slug = rv.user_slug
       LEFT JOIN restaurants r ON r.id = d.restaurant_id
       WHERE rv.status = 'out'
         AND d.is_historical = 0
         AND d.status != 'cancelled'
         AND (d.status != 'scheduled' OR d.id = ?)
       ORDER BY d.dinner_date DESC, rv.updated_at DESC, rv.id DESC
       LIMIT 60`,
    )
      .bind(activeId)
      .all<SelloutLogRow>()
  ).results ?? [];

  const trackableDinners = (
    await env.DB.prepare(
      `SELECT d.id, d.week_key, d.dinner_date, d.day_of_week, d.host_slug, d.host_label, d.status,
              r.name AS restaurant_name
       FROM dinners d
       LEFT JOIN restaurants r ON r.id = d.restaurant_id
       WHERE d.is_historical = 0
         AND d.status != 'cancelled'
         AND (d.status != 'scheduled' OR d.id = ?)
       ORDER BY d.dinner_date DESC
       LIMIT 12`,
    )
      .bind(activeId)
      .all<TrackableDinnerRow>()
  ).results ?? [];

  const myPushCount = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM push_subscriptions WHERE user_slug = ?')
    .bind(currentUser.slug)
    .first<{ cnt: number }>();

  return {
    user: {
      slug: currentUser.slug,
      name: currentUser.name,
      email: currentUser.email,
      avatar_class: currentUser.avatar_class,
      initials: currentUser.initials,
      is_rotation: currentUser.is_rotation === 1,
      notify_night_vote: currentUser.notify_night_vote === 1,
      notify_place: currentUser.notify_place === 1,
      notify_reminder: currentUser.notify_reminder === 1,
      walkthrough_seen: Boolean(currentUser.walkthrough_seen_at),
      whats_new_seen_id: currentUser.whats_new_seen_id ?? null,
      push_enabled: Number(myPushCount?.cnt ?? 0) > 0,
    },
    whatsNew: buildWhatsNewPayload(currentUser.whats_new_seen_id ?? null, users),
    stats: counts,
    latestEbReviewed,
    hostStats,
    selloutStats,
    recentSellouts,
    trackableDinners,
    users,
    thisWeek: active
      ? {
          dinner: active,
          place: activePlace,
          directions_url: activePlace ? buildDirectionsUrl(activePlace) : null,
          nightVotes,
          noonVotes,
          noonCandidates,
          rsvps,
          headcount,
          ratings,
          photos: activePhotos,
          comments: activeComments,
        }
      : null,
    upcoming,
    recentRotationOverrides,
    recentDinners,
    lastDinnerRatings,
    lastDinnerPhotos,
    today: todayStr,
    vapidPublicKey: env.VAPID_PUBLIC_KEY ?? null,
    appUrl: env.APP_URL,
    githubRepo: env.GITHUB_REPO,
  };
}
