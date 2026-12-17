import {
  SEASON_THEMES,
  normalizeSeasonThemePref,
  resolveAutoSeasonTheme,
  resolveEffectiveSeasonTheme,
  getSeasonThemeMeta,
  getThemeColor,
} from './themes.js';

const PLACES_PAGE_SIZE = 15;

const state = {
  tab: 'week',
  bootstrap: null,
  places: [],
  history: [],
  historyTotal: 0,
  historyQuery: '',
  historyHost: '',
  historyPlaceId: null,
  expandedHistoryVoteIds: {},
  placesQuery: '',
  placesSort: 'visits',
  placesFilter: 'all',
  placesPage: 1,
  syncPageToSelectedPlace: false,
  selectedPlaceId: null,
  placeReviews: {},
  walkStep: 0,
  ratingScore: 5,
  modalRatingScore: 5,
  pickerDay: 'Tuesday',
  changeNightDay: 'Tuesday',
  pickerKeepNightVote: true,
  pickerAllowKeepNightVote: false,
  pickerFilter: 'all',
  pollFilter: 'all',
  nightReasonDraft: null,
  nightReasonDinnerId: null,
  focusNightReason: false,
  rsvpExcuseDraft: null,
  rsvpExcuseDinnerId: null,
  extraGuestNamesDraft: null,
  extraGuestNamesDinnerId: null,
  commentDraft: '',
  commentDinnerId: null,
  replyToCommentId: null,
  replyToAuthorName: '',
  replyToSnippet: '',
  crewRsvpModalDinnerId: null,
  crewRsvpFocusSlug: null,
  selloutModalDinnerId: null,
  pollCandidateIds: [],
  pollSearchQuery: '',
  luckyDinnerId: null,
  luckyDinnerDate: null,
  luckyHostLabel: '',
  luckyNightOpen: false,
  luckyMode: 'pick',
  luckyPool: 'any',
  luckyPollCount: 4,
  luckyPlaces: [],
  luckySeenIds: [],
  luckyPoolUsed: 'any',
  luckyEligibleCount: 0,
  luckyLoading: false,
  whatsNewOpen: false,
  whatsNewShowAll: false,
  photosById: {},
  pendingPhotoUpload: null,
  pendingModalPhoto: null,
  beers: [],
  beerStats: { total: 0, avg_rating: null, breweries: 0, styles: 0 },
  beersQuery: '',
  beersUser: '',
  beersSort: 'recent',
  beersLoading: false,
  beerRating: 5,
  pendingBeerPhoto: null,
  pendingIssueScreenshot: null,
  photoUploadExtraDinners: [],
  lightboxConfirmDeleteId: null,
  lastBootstrapAt: 0,
  rotationDraftOrder: null,
  rotationDraftDirty: false,
  rotationApplyUpcoming: true,
  rotationSaving: false,
  theme: localStorage.getItem('mn_theme') || 'light',
  seasonTheme: normalizeSeasonThemePref(localStorage.getItem('mn_season_theme')),
  deferredInstallPrompt: null,
  installBannerDismissed: localStorage.getItem('mn_install_dismissed') === '1',
  mapInstances: [],
};

function resolveEffectiveTheme(pref) {
  if (pref === 'dark') return 'dark';
  if (pref === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) return 'dark';
  return 'light';
}

function syncThemeChrome() {
  const effectiveMode = resolveEffectiveTheme(state.theme);
  const effectiveSeason = resolveEffectiveSeasonTheme(state.seasonTheme, getTodayCentralIso());
  const meta = getSeasonThemeMeta(effectiveSeason);

  document.documentElement.dataset.theme = effectiveMode;
  document.documentElement.dataset.season = effectiveSeason;

  const themeColorMeta = document.querySelector('meta[name="theme-color"]');
  if (themeColorMeta) {
    themeColorMeta.setAttribute('content', getThemeColor(effectiveSeason, effectiveMode));
  }

  const brandBadge = document.getElementById('brand-season-badge');
  if (brandBadge) {
    if (effectiveSeason !== 'classic') {
      brandBadge.textContent = meta.emoji;
      brandBadge.classList.remove('hidden');
      brandBadge.title = `${meta.name} theme`;
    } else {
      brandBadge.textContent = '';
      brandBadge.classList.add('hidden');
      brandBadge.removeAttribute('title');
    }
  }

  const menuHint = document.getElementById('menu-settings-hint');
  if (menuHint) {
    const modeLabel = effectiveMode === 'dark' ? 'Dark' : 'Light';
    menuHint.textContent =
      effectiveSeason !== 'classic' ? `${meta.emoji} ${meta.name} · ${modeLabel}` : `Theme · ${modeLabel}`;
  }
}

function applyTheme(pref) {
  const valid = pref === 'dark' || pref === 'system' ? pref : 'light';
  state.theme = valid;
  localStorage.setItem('mn_theme', valid);
  syncThemeChrome();
}

function applySeasonTheme(pref) {
  const valid = normalizeSeasonThemePref(pref);
  state.seasonTheme = valid;
  localStorage.setItem('mn_season_theme', valid);
  syncThemeChrome();
}

applyTheme(state.theme);

window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
  if (state.theme === 'system') syncThemeChrome();
});

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  state.deferredInstallPrompt = e;
  render();
});

window.addEventListener('appinstalled', () => {
  state.deferredInstallPrompt = null;
  toast('Man Night app installed!');
  render();
});

const OSM_STYLE = {
  version: 8,
  sources: {
    osm: {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      attribution:
        '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
      maxzoom: 19,
    },
  },
  layers: [{ id: 'osm-tiles', type: 'raster', source: 'osm', minzoom: 0, maxzoom: 19 }],
};

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

function fmtShortDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function fmtTime(hhmm) {
  const raw = String(hhmm || '18:30').trim();
  const match = /^(\d{1,2}):(\d{2})$/.exec(raw);
  if (!match) return raw || '6:30 PM';
  const h = Number(match[1]);
  const m = Number(match[2]);
  const period = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, '0')} ${period}`;
}

function monthLabel(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const WEEKDAY_TO_ISO = { Monday: 1, Tuesday: 2, Wednesday: 3, Thursday: 4, Friday: 5, Saturday: 6, Sunday: 7 };

function normalizeWeekdayUi(raw, fallback = 'Tuesday') {
  if (typeof raw !== 'string') return fallback;
  const clean = raw.trim().toLowerCase();
  return WEEKDAYS.find((d) => d.toLowerCase() === clean) || fallback;
}

function dateForWeekdayInIsoWeek(isoDate, targetDay) {
  if (!isoDate) return '';
  const day = normalizeWeekdayUi(targetDay);
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const currentIsoDow = dt.getUTCDay() || 7;
  return shiftIsoDate(isoDate, WEEKDAY_TO_ISO[day] - currentIsoDow);
}

function shiftIsoDate(isoDate, deltaDays) {
  if (!isoDate) return '';
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function getTodayCentralIso() {
  const serverToday = state.bootstrap?.today;
  if (typeof serverToday === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(serverToday)) {
    return serverToday;
  }
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Chicago',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const map = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  return `${map.year}-${map.month}-${map.day}`;
}

function effectiveLastVisited(place, todayIso = getTodayCentralIso()) {
  const d = place?.last_visited;
  return d && d <= todayIso ? d : null;
}

function parsePollIds(raw) {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
  } catch {
    return [];
  }
}

function avatarHtml(slug, name, size = '', title = '') {
  const users = state.bootstrap?.users || [];
  const u = users.find((x) => x.slug === slug);
  const cls = u?.avatar_class || 'avn';
  const init = u?.initials || (name || '?').slice(0, 1).toUpperCase();
  const titleAttr = title ? ` title="${esc(title)}"` : '';
  return `<span class="av ${cls} ${size}"${titleAttr}>${esc(init)}</span>`;
}

function starsText(score) {
  const s = Math.max(0, Math.min(5, Number(score) || 0));
  return `${'★'.repeat(s)}${'☆'.repeat(5 - s)}`;
}

function fmtPrice(amount) {
  if (amount == null || amount === '' || isNaN(Number(amount))) return '';
  return `$${Number(amount).toFixed(2)}`;
}

function fmtCommentTime(iso) {
  if (!iso) return '';
  const normalized = iso.includes('T') ? iso : `${iso.replace(' ', 'T')}Z`;
  const dt = new Date(normalized);
  if (isNaN(dt.getTime())) return String(iso);
  const diffSec = Math.floor((Date.now() - dt.getTime()) / 1000);
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return dt.toLocaleString('en-US', {
    timeZone: 'America/Chicago',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function getTaggableUsers() {
  return (state.bootstrap?.users || []).filter((u) => u && u.is_active !== 0);
}

function findCommentMentionToken(text, cursorPos) {
  const before = String(text || '').slice(0, cursorPos);
  const match = /(?:^|[\s(\[{"',;:])@([a-zA-Z0-9_-]*)$/.exec(before);
  if (!match) return null;
  const query = (match[1] || '').toLowerCase();
  const atIndex = before.lastIndexOf('@');
  if (atIndex < 0) return null;
  return { start: atIndex, end: cursorPos, query };
}

function renderCommentBody(body) {
  const raw = String(body || '');
  const users = getTaggableUsers();
  const knownTokens = new Set();
  for (const u of users) {
    if (u.slug) knownTokens.add(String(u.slug).toLowerCase());
    if (u.name) {
      knownTokens.add(String(u.name).toLowerCase());
      const first = String(u.name).trim().split(/\s+/)[0];
      if (first) knownTokens.add(first.toLowerCase());
    }
  }
  const re = /(^|[\s(\[{"',;:])(@([a-zA-Z0-9_-]{1,32}))(?=$|[\s.,!?;:)\]}"'])/g;
  let out = '';
  let lastIndex = 0;
  for (const m of raw.matchAll(re)) {
    const idx = m.index ?? 0;
    const prefix = m[1] || '';
    const fullAt = m[2] || '';
    const token = (m[3] || '').toLowerCase();
    out += esc(raw.slice(lastIndex, idx + prefix.length));
    if (knownTokens.has(token)) {
      out += `<span class="mention-tag">${esc(fullAt)}</span>`;
    } else {
      out += esc(fullAt);
    }
    lastIndex = idx + prefix.length + fullAt.length;
  }
  out += esc(raw.slice(lastIndex));
  return out.replace(/\n/g, '<br>');
}

function updateCommentMentionMenu() {
  const menu = document.getElementById('comment-mention-menu');
  const input = document.getElementById('week-comment-input');
  if (!menu || !input) return;
  const cursor = typeof input.selectionStart === 'number' ? input.selectionStart : input.value.length;
  const activeToken = findCommentMentionToken(input.value, cursor);
  if (!activeToken) {
    menu.classList.add('hidden');
    menu.innerHTML = '';
    return;
  }
  const q = activeToken.query;
  const matches = getTaggableUsers().filter((u) => {
    const name = String(u.name || '').toLowerCase();
    const slug = String(u.slug || '').toLowerCase();
    return !q || name.startsWith(q) || slug.startsWith(q);
  });
  if (matches.length === 0) {
    menu.classList.add('hidden');
    menu.innerHTML = '';
    return;
  }
  menu.innerHTML = matches
    .map(
      (u) => `
        <button type="button" class="mention-menu-item" data-action="pick-mention" data-name="${esc(u.name)}">
          ${avatarHtml(u.slug, u.name, 'sm')}
          <span>@${esc(u.name)}</span>
        </button>
      `,
    )
    .join('');
  menu.classList.remove('hidden');
}

function insertMentionIntoComment(name, replaceActiveToken) {
  const input = document.getElementById('week-comment-input');
  if (!input || !name) return;
  const val = input.value;
  const cursor = typeof input.selectionStart === 'number' ? input.selectionStart : val.length;
  let start = cursor;
  let end = cursor;
  if (replaceActiveToken) {
    const tok = findCommentMentionToken(val, cursor);
    if (tok) {
      start = tok.start;
      end = tok.end;
    }
  }
  const needsLeadingSpace = start > 0 && !/[\s(\[{"']/.test(val[start - 1]);
  const insertText = `${needsLeadingSpace ? ' ' : ''}@${name} `;
  const nextVal = val.slice(0, start) + insertText + val.slice(end);
  input.value = nextVal.slice(0, 500);
  state.commentDinnerId = state.bootstrap?.thisWeek?.dinner?.id ?? null;
  state.commentDraft = input.value;
  const nextPos = Math.min(input.value.length, start + insertText.length);
  input.focus();
  input.setSelectionRange(nextPos, nextPos);
  const menu = document.getElementById('comment-mention-menu');
  if (menu) {
    menu.classList.add('hidden');
    menu.innerHTML = '';
  }
}

function renderReviewItem(r, showDate = false) {
  const name = r.user_name || r.user_slug;
  const hasDetails = Boolean(r.dish || r.appetizer || r.comment || (r.price != null && !isNaN(Number(r.price))));
  const priceBadge = r.price != null && !isNaN(Number(r.price))
    ? `<span class="review-price" title="Meal price">💵 ${fmtPrice(r.price)}</span>`
    : '';
  return `
    <div class="review-item">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
        <div style="display:flex;align-items:center;gap:6px;">
          ${avatarHtml(r.user_slug, name, 'sm')}
          <strong style="font-size:13px;">${esc(name)}</strong>
          ${showDate && r.dinner_date ? `<span class="tabular" style="font-size:11px;color:var(--muted);">· ${fmtShortDate(r.dinner_date)}</span>` : ''}
          ${priceBadge}
        </div>
        <span class="review-stars" aria-label="${r.score} out of 5 stars">${starsText(r.score)}</span>
      </div>
      ${
        r.appetizer || r.dish
          ? `<div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:4px;">
               ${r.appetizer ? `<div class="review-appetizer">🥟 ${esc(r.appetizer)}</div>` : ''}
               ${r.dish ? `<div class="review-dish">🍽️ ${esc(r.dish)}</div>` : ''}
             </div>`
          : ''
      }
      ${r.comment ? `<div style="margin-top:4px;color:var(--ink);">${esc(r.comment)}</div>` : ''}
      ${!hasDetails ? `<div style="margin-top:3px;font-size:12px;color:var(--muted);">Rated ${r.score}/5</div>` : ''}
    </div>
  `;
}

function registerPhotos(list) {
  for (const p of list || []) {
    if (p && p.id != null) {
      state.photosById[Number(p.id)] = p;
    }
  }
}

function parsePhotoIdCsv(csv) {
  if (!csv) return [];
  return String(csv)
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n > 0);
}

function renderPhotoGallery(photos, opts = {}) {
  if (!photos || !photos.length) return '';
  registerPhotos(photos);
  const idsCsv = photos.map((p) => Number(p.id)).join(',');
  const returnAttr = opts.returnDinnerId ? ` data-return-dinner="${Number(opts.returnDinnerId)}"` : '';
  return `
    <div class="meal-photo-grid">
      ${photos
        .map((p) => {
          const who = p.user_name || p.user_slug;
          const titleLine = p.dish || p.appetizer || p.caption || '';
          const dateBit =
            opts.showDate && (p.dinner_date || p.created_at)
              ? ` · ${fmtShortDate(p.dinner_date || String(p.created_at).slice(0, 10))}`
              : '';
          return `
            <button type="button" class="meal-photo-tile" data-action="view-meal-photo" data-photo-id="${Number(p.id)}" data-gallery-ids="${esc(idsCsv)}"${returnAttr}>
              <img src="${esc(p.image_url)}" alt="${esc(titleLine || `${who}'s meal photo`)}" loading="lazy" />
              <div class="meal-photo-tile-meta">
                ${titleLine ? `<span class="meal-photo-tile-dish">${esc(titleLine)}</span>` : ''}
                <span class="meal-photo-tile-by">${esc(who)}${dateBit}</span>
              </div>
            </button>
          `;
        })
        .join('')}
    </div>
  `;
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read photo file'));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode photo — try JPEG, PNG, WebP, or GIF'));
    img.src = src;
  });
}

function approxDataUrlBytes(dataUrl) {
  const commaIdx = dataUrl.indexOf(',');
  const b64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  return Math.floor((b64.length * 3) / 4);
}

async function prepareMealPhotoUpload(file) {
  if (!file) throw new Error('Choose a photo first');
  const mime = String(file.type || '').toLowerCase();
  if ((mime && !mime.startsWith('image/')) || mime === 'image/svg+xml') {
    throw new Error('Please choose a JPEG, PNG, WebP, or GIF photo.');
  }
  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImageElement(rawDataUrl);
  const srcW = Number(img.naturalWidth || img.width || 0) || null;
  const srcH = Number(img.naturalHeight || img.height || 0) || null;

  if (mime === 'image/gif' && file.size <= 520 * 1024) {
    return {
      dataUrl: rawDataUrl,
      mimeType: 'image/gif',
      width: srcW,
      height: srcH,
      byteSize: file.size,
      fileName: file.name || 'meal.gif',
    };
  }

  const steps = [
    [1280, 0.82],
    [1024, 0.74],
    [800, 0.66],
    [640, 0.58],
    [480, 0.52],
  ];
  const baseW = srcW || 1024;
  const baseH = srcH || 768;

  for (const [maxDim, quality] of steps) {
    const scale = Math.min(1, maxDim / Math.max(baseW, baseH));
    const width = Math.max(1, Math.round(baseW * scale));
    const height = Math.max(1, Math.round(baseH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Browser canvas unavailable for image resize');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    const compressedUrl = canvas.toDataURL('image/jpeg', quality);
    const byteSize = approxDataUrlBytes(compressedUrl);
    if (byteSize <= 540 * 1024) {
      return {
        dataUrl: compressedUrl,
        mimeType: 'image/jpeg',
        width,
        height,
        byteSize,
        fileName: file.name || 'meal.jpg',
      };
    }
  }

  throw new Error('Photo could not be compressed under 600 KB. Try cropping or picking another photo.');
}

function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.add('hidden'), 3200);
}

async function api(path, options = {}) {
  const resp = await fetch(path, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data.error || `Request failed (${resp.status})`);
  }
  return data;
}

function clearMaps() {
  for (const m of state.mapInstances) {
    try { m.remove(); } catch {}
  }
  state.mapInstances = [];
}

function urlBase64ToUint8Array(base64String) {
  const pad = '='.repeat((4 - (base64String.length % 4)) % 4);
  const b64 = (base64String + pad).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function isIosSafari() {
  const ua = navigator.userAgent || '';
  return /iPhone|iPad|iPod/i.test(ua);
}

function isStandalonePwa() {
  return window.matchMedia('(display-mode: standalone)').matches || Boolean(navigator.standalone);
}

async function enableWebPush() {
  const vapidKey = state.bootstrap?.vapidPublicKey;
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    throw new Error('This browser does not support Web Push notifications.');
  }
  if (isIosSafari() && !isStandalonePwa()) {
    throw new Error('On iPhone, add Man Night to your Home Screen first, then open it from the icon.');
  }
  if (!vapidKey) {
    throw new Error('Push VAPID key is not configured yet.');
  }
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') {
    throw new Error('Notification permission was denied.');
  }
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidKey),
    });
  }
  const json = sub.toJSON();
  await api('/api/push/subscribe', {
    method: 'POST',
    body: JSON.stringify({ endpoint: json.endpoint, keys: json.keys }),
  });
  toast('Push notifications enabled!');
  await refreshBootstrap();
}

function syncUserHeader(user) {
  const pill = document.getElementById('user-pill');
  const avatarEl = document.getElementById('user-avatar');
  const nameEl = document.getElementById('user-name');
  const menuName = document.getElementById('user-menu-name');
  const menuEmail = document.getElementById('user-menu-email');

  if (pill) {
    pill.classList.remove('user-pill-loading');
    pill.setAttribute('aria-busy', 'false');
  }

  if (!user) {
    if (pill) pill.setAttribute('aria-label', 'Account & Settings');
    if (avatarEl) {
      avatarEl.className = 'av avn';
      avatarEl.textContent = '?';
    }
    if (nameEl) nameEl.textContent = 'Account';
    if (menuName) menuName.textContent = 'Not signed in';
    if (menuEmail) menuEmail.textContent = 'Could not verify account';
    return;
  }

  const avatarClass = /^av[a-z]+$/.test(String(user.avatar_class || '')) ? user.avatar_class : 'avn';
  const initials = String(user.initials || (user.name || '?').slice(0, 1)).toUpperCase();
  const displayName = user.name || 'Account';

  if (pill) pill.setAttribute('aria-label', `${displayName} — Account & Settings`);
  if (avatarEl) {
    avatarEl.className = `av ${avatarClass}`;
    avatarEl.textContent = initials;
  }
  if (nameEl) nameEl.textContent = displayName;
  if (menuName) menuName.textContent = displayName;
  if (menuEmail) menuEmail.textContent = user.email || '';
}

async function refreshBootstrap() {
  state.bootstrap = await api('/api/bootstrap');
  state.lastBootstrapAt = Date.now();
  syncRotationDraftFromBootstrap(false);
  syncThemeChrome();
  const { user, stats } = state.bootstrap;
  const myLast = (state.bootstrap.lastDinnerRatings || []).find((r) => r.user_slug === user.slug);
  state.ratingScore = myLast ? Number(myLast.score) : 5;
  document.getElementById('hdr-count').textContent = stats?.total_dinners ?? 614;
  syncUserHeader(user);
  syncWhatsNewHeaderBadge();
  render();
}

async function loadPlacesIfNeeded() {
  if (state.places.length === 0) {
    const res = await api('/api/places');
    state.places = res.places || [];
  }
}

async function loadHistory(append = false) {
  const offset = append ? state.history.length : 0;
  const qs = new URLSearchParams({
    limit: '60',
    offset: String(offset),
  });
  if (state.historyQuery) qs.set('q', state.historyQuery);
  if (state.historyHost) qs.set('host', state.historyHost);
  if (state.historyPlaceId) qs.set('placeId', String(state.historyPlaceId));
  const res = await api(`/api/history?${qs.toString()}`);
  state.history = append ? [...state.history, ...(res.items || [])] : (res.items || []);
  state.historyTotal = res.total || 0;
  if (state.tab === 'history') render();
}

function hasEbReview(place) {
  const url = place?.eb_review_url;
  return typeof url === 'string' && /^https?:\/\/(?:www\.)?wichitabyeb\.com\/.+/i.test(url.trim()) && !/\/directory-restaurants\//i.test(url);
}

function syncPlacesFilterToSelected() {
  if (!state.selectedPlaceId) return;
  const target =
    state.places.find((p) => Number(p.id) === Number(state.selectedPlaceId)) ||
    (Number(state.bootstrap?.latestEbReviewed?.id) === Number(state.selectedPlaceId)
      ? state.bootstrap.latestEbReviewed
      : null);
  if (!target) return;
  if (target.is_closed) {
    state.placesFilter = 'closed';
  } else if (Number(target.visit_count || 0) === 0) {
    state.placesFilter = 'untried';
  } else if (state.placesFilter === 'untried' || state.placesFilter === 'closed') {
    state.placesFilter = 'all';
  }
}

function getRotationSlugsFromBootstrap() {
  return (state.bootstrap?.users || []).filter((u) => u.is_rotation).map((u) => u.slug);
}

function computeRotationDirty(order) {
  const baseline = getRotationSlugsFromBootstrap();
  if (!Array.isArray(order) || order.length !== baseline.length) return true;
  return order.some((slug, i) => slug !== baseline[i]);
}

function syncRotationDraftFromBootstrap(force = false) {
  const baseline = getRotationSlugsFromBootstrap();
  if (force || !state.rotationDraftDirty || !Array.isArray(state.rotationDraftOrder)) {
    state.rotationDraftOrder = [...baseline];
    state.rotationDraftDirty = false;
  }
}

function setTab(tab) {
  state.tab = tab;
  document.querySelectorAll('.nav-btn[data-tab]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tab);
  });
  document.querySelectorAll('.mob-btn[data-tab]').forEach((btn) => {
    const mobTarget = tab === 'rotation' ? 'crew' : tab;
    btn.classList.toggle('active', btn.dataset.tab === mobTarget);
  });
  if (tab === 'rotation') {
    syncRotationDraftFromBootstrap(false);
  }
  if (tab === 'places') {
    loadPlacesIfNeeded().then(() => {
      syncPlacesFilterToSelected();
      render();
    });
  } else if (tab === 'history') {
    loadHistory(false);
  } else if (tab === 'beers') {
    loadBeers();
  } else {
    render();
  }
}

function whatsNewStorageKey() {
  const slug = state.bootstrap?.user?.slug || 'anon';
  return `mn_whats_new_seen_${slug}`;
}

function hasUnseenWhatsNew() {
  const wn = state.bootstrap?.whatsNew;
  if (!wn?.latestId) return false;
  if (!wn.hasUnseen) {
    if (wn.seenId) {
      try {
        localStorage.setItem(whatsNewStorageKey(), wn.seenId);
      } catch {}
    }
    return false;
  }
  try {
    if (localStorage.getItem(whatsNewStorageKey()) === wn.latestId) {
      return false;
    }
  } catch {}
  return true;
}

function syncWhatsNewHeaderBadge() {
  const wn = state.bootstrap?.whatsNew;
  const pill = document.getElementById('btn-whats-new');
  const badge = document.getElementById('whats-new-badge');
  const menuHint = document.getElementById('menu-whats-new-hint');
  const unseen = hasUnseenWhatsNew() ? Math.max(1, Number(wn?.unseenCount) || 1) : 0;
  if (pill) pill.classList.toggle('has-unseen', unseen > 0);
  if (badge) {
    if (unseen > 0) {
      badge.textContent = unseen > 9 ? '9+' : String(unseen);
      badge.classList.remove('hidden');
    } else {
      badge.textContent = '';
      badge.classList.add('hidden');
    }
  }
  if (menuHint) {
    menuHint.textContent = unseen > 0 ? `${unseen} new` : 'Updates & credits';
  }
}

function acknowledgeWhatsNew() {
  const wn = state.bootstrap?.whatsNew;
  const latestId = wn?.latestId;
  if (!latestId) return;
  try {
    localStorage.setItem(whatsNewStorageKey(), latestId);
  } catch {}
  wn.seenId = latestId;
  wn.hasUnseen = false;
  wn.unseenCount = 0;
  if (Array.isArray(wn.entries)) {
    wn.entries = wn.entries.map((entry) => ({ ...entry, isNew: false }));
  }
  if (state.bootstrap?.user) {
    state.bootstrap.user.whats_new_seen_id = latestId;
  }
  syncWhatsNewHeaderBadge();
  api('/api/user/whats-new', {
    method: 'POST',
    body: JSON.stringify({ seenId: latestId }),
  }).catch(() => {});
}

function renderWhatsNewModalContent() {
  const container = document.getElementById('whats-new-modal-body');
  if (!container) return;
  const wn = state.bootstrap?.whatsNew;
  const entries = wn?.entries || [];
  const unseenEntries = entries.filter((e) => e.isNew);
  const seenEntries = entries.filter((e) => !e.isNew);
  const visibleEntries =
    state.whatsNewShowAll || unseenEntries.length === 0 ? entries : unseenEntries;
  const repo = state.bootstrap?.githubRepo || 'tylermiranda/man-night';

  const headerBadge =
    unseenEntries.length > 0
      ? `<span class="badge badge-red tabular">${unseenEntries.length} new</span>`
      : `<span class="badge badge-muted tabular">${entries.length} update${entries.length === 1 ? '' : 's'}</span>`;

  const cardsHtml = visibleEntries.length
    ? visibleEntries
        .map((entry) => {
          const kindBadge =
            entry.kind === 'fix'
              ? '<span class="badge badge-ok">🔧 Bug fix</span>'
              : '<span class="badge badge-red">✨ New feature</span>';
          const newPill =
            entry.isNew && seenEntries.length > 0
              ? '<span class="badge badge-gold">New</span>'
              : '';
          const issueHref =
            entry.issueNumber && repo
              ? `https://github.com/${esc(repo)}/issues/${Number(entry.issueNumber)}`
              : null;
          const creditHtml = entry.creditLabel
            ? `
              <div class="whats-new-credit">
                <div class="whats-new-credit-who">
                  ${entry.creditSlug ? avatarHtml(entry.creditSlug, entry.creditName || entry.creditSlug, 'sm') : ''}
                  <span aria-hidden="true">${entry.creditRole === 'bug_report' ? '🐛' : '💡'}</span>
                  <strong>${esc(entry.creditLabel)}</strong>
                </div>
                ${issueHref ? `<a class="whats-new-issue-link" href="${issueHref}" target="_blank" rel="noopener">#${Number(entry.issueNumber)} ↗</a>` : ''}
              </div>
            `
            : '';
          return `
            <article class="whats-new-card ${entry.isNew ? 'is-new' : ''}">
              <div class="whats-new-card-top">
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                  ${kindBadge}
                  ${newPill}
                </div>
                <span class="tabular" style="font-size:11px;color:var(--muted);">${fmtShortDate(entry.date)}</span>
              </div>
              <h3 class="whats-new-title">${esc(entry.title)}</h3>
              <p class="whats-new-summary">${esc(entry.summary)}</p>
              ${creditHtml}
            </article>
          `;
        })
        .join('')
    : '<div class="whats-new-card"><p class="whats-new-summary">No changelog updates yet.</p></div>';

  const showEarlierHtml =
    !state.whatsNewShowAll && seenEntries.length > 0
      ? `<button type="button" class="whats-new-more-btn" data-action="whats-new-show-all">Show ${seenEntries.length} earlier update${seenEntries.length === 1 ? '' : 's'} ▾</button>`
      : '';

  container.innerHTML = `
    <div class="card-kicker" style="margin-bottom:6px;">
      <span>✨ Club Changelog</span>
      ${headerBadge}
    </div>
    <h2 class="hero-title" style="font-size:22px;margin-bottom:4px;">What’s New in Man Night</h2>
    <p class="hero-sub" style="margin-bottom:14px;font-size:13px;">Fresh features and fixes — with credit whenever a crew member called it out.</p>
    <div class="whats-new-list">${cardsHtml}</div>
    ${showEarlierHtml}
    <div class="btn-row" style="justify-content:space-between;margin-top:14px;">
      <button type="button" class="btn btn-outline btn-sm" data-action="whats-new-report">💡 Pitch an idea / bug</button>
      <button type="button" class="btn btn-primary btn-sm" data-action="whats-new-close">Got it</button>
    </div>
  `;
}

function openWhatsNewModal({ auto = false } = {}) {
  const entries = state.bootstrap?.whatsNew?.entries || [];
  if (!entries.length) {
    if (!auto) toast('No updates recorded yet');
    return;
  }
  const unseenEntries = entries.filter((e) => e.isNew);
  const seenEntries = entries.filter((e) => !e.isNew);
  state.whatsNewOpen = true;
  state.whatsNewShowAll = !(auto && unseenEntries.length > 0 && seenEntries.length > 0);
  openModal('<div id="whats-new-modal-body"></div>');
  renderWhatsNewModalContent();
}

function openModal(html) {
  if (state.whatsNewOpen && !String(html).includes('id="whats-new-modal-body"')) {
    state.whatsNewOpen = false;
    acknowledgeWhatsNew();
  }
  const backdrop = document.getElementById('modal-backdrop');
  const panel = document.getElementById('modal-panel');
  panel.innerHTML = html;
  backdrop.classList.remove('hidden');
}

function closeModal() {
  if (state.whatsNewOpen) {
    state.whatsNewOpen = false;
    acknowledgeWhatsNew();
  }
  document.getElementById('modal-backdrop').classList.add('hidden');
  document.getElementById('modal-panel').innerHTML = '';
}

function renderNightVoteReasons(nightVotes, kickerLabel = 'Crew vote reasons') {
  const withReasons = (nightVotes || []).filter((v) => v.reason && String(v.reason).trim().length > 0);
  if (!withReasons.length) return '';
  const users = state.bootstrap?.users || [];
  return `
    <div class="night-reasons-section">
      <div class="night-reasons-kicker">${esc(kickerLabel)}</div>
      <div class="night-reasons-list">
        ${withReasons
          .map((v) => {
            const u = users.find((x) => x.slug === v.user_slug);
            const voterName = v.user_name || u?.name || v.user_slug;
            const isTue = v.choice === 'tuesday';
            const choiceBadge = v.choice === 'tuesday' ? 'Tuesday' : v.choice === 'wednesday' ? 'Wednesday' : 'Either day';
            const badgeClass = v.choice === 'tuesday' ? 'badge-red' : v.choice === 'wednesday' ? 'badge-muted' : 'badge-ok';
            return `
              <div class="night-reason-item">
                <div class="night-reason-item-head">
                  <div style="display:flex;align-items:center;gap:6px;">
                    ${avatarHtml(v.user_slug, voterName, 'sm')}
                    <strong style="font-size:13px;">${esc(voterName)}</strong>
                  </div>
                  <span class="badge ${badgeClass}">${choiceBadge}</span>
                </div>
                <div class="night-reason-item-body">${esc(v.reason)}</div>
              </div>
            `;
          })
          .join('')}
      </div>
    </div>
  `;
}

function summarizeNightVotes(nightVotes, winningDay) {
  const votes = Array.isArray(nightVotes) ? nightVotes : [];
  const tueOnly = votes.filter((v) => v.choice === 'tuesday');
  const wedOnly = votes.filter((v) => v.choice === 'wednesday');
  const bothOnly = votes.filter((v) => v.choice === 'both');
  const tueTotal = tueOnly.length + bothOnly.length;
  const wedTotal = wedOnly.length + bothOnly.length;
  const totalVoters = votes.length;
  const winner = WEEKDAYS.includes(winningDay)
    ? winningDay
    : tueTotal >= wedTotal
      ? 'Tuesday'
      : 'Wednesday';

  let headline;
  let shortLabel;
  if (totalVoters === 0) {
    headline = winner !== 'Tuesday' ? `No votes cast · Set to ${winner}` : 'No votes cast · Tuesday default';
    shortLabel = '0 votes';
  } else if (tueTotal === wedTotal) {
    headline =
      winner === 'Tuesday' || winner === 'Wednesday'
        ? `Tied ${tueTotal}–${wedTotal} · ${winner} wins tie`
        : `Tied ${tueTotal}–${wedTotal} · Moved to ${winner}`;
    shortLabel = `Tied ${tueTotal}–${wedTotal}`;
  } else {
    const leadDay = tueTotal > wedTotal ? 'Tuesday' : 'Wednesday';
    const high = Math.max(tueTotal, wedTotal);
    const low = Math.min(tueTotal, wedTotal);
    headline = leadDay === winner ? `${leadDay} won ${high}–${low}` : `${leadDay} led ${high}–${low} · Moved to ${winner}`;
    shortLabel = `${leadDay.slice(0, 3)} ${high}–${low}`;
  }

  return { tueOnly, wedOnly, bothOnly, tueTotal, wedTotal, totalVoters, winner, headline, shortLabel };
}

function renderNightVoteResults(nightVotes, winningDay, options = {}) {
  const { kickerLabel = 'Night vote result', compact = false } = options;
  const summary = summarizeNightVotes(nightVotes, winningDay);
  if (summary.totalVoters === 0 && compact) return '';

  if (summary.totalVoters === 0) {
    return `
      <div class="night-results-section">
        <div class="night-results-head">
          <span class="night-reasons-kicker" style="margin-bottom:0;">${esc(kickerLabel)}</span>
          <span class="badge badge-muted">${esc(summary.headline)}</span>
        </div>
      </div>
    `;
  }

  const users = state.bootstrap?.users || [];
  const renderVoterList = (rows, emptyText) => {
    if (!rows.length) return `<div class="night-result-empty">${esc(emptyText)}</div>`;
    return `
      <div class="night-result-voters">
        ${rows
          .map((v) => {
            const u = users.find((x) => x.slug === v.user_slug);
            const voterName = v.user_name || u?.name || v.user_slug;
            const reasonTxt = v.reason && String(v.reason).trim();
            return `
              <div class="night-result-voter">
                <div class="night-result-voter-head">
                  ${avatarHtml(v.user_slug, voterName, 'sm')}
                  <span>${esc(voterName)}</span>
                </div>
                ${reasonTxt ? `<div class="night-result-reason">${esc(reasonTxt)}</div>` : ''}
              </div>
            `;
          })
          .join('')}
      </div>
    `;
  };

  const renderGroup = (label, countLabel, rows, emptyText, isWinner) => `
    <div class="night-result-group${isWinner ? ' is-winner' : ''}">
      <div class="night-result-group-head">
        <strong>${esc(label)}</strong>
        <span class="badge ${isWinner ? 'badge-ok' : 'badge-muted'} tabular">${esc(countLabel)}</span>
      </div>
      ${renderVoterList(rows, emptyText)}
    </div>
  `;

  return `
    <div class="night-results-section">
      <div class="night-results-head">
        <span class="night-reasons-kicker" style="margin-bottom:0;">${esc(kickerLabel)}</span>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <span class="badge badge-ok">✓ ${esc(summary.headline)}</span>
          <span class="night-results-meta tabular">${summary.totalVoters} voted</span>
        </div>
      </div>
      <div class="night-results-groups">
        ${renderGroup(
          'Tuesday',
          `${summary.tueTotal} ${summary.tueTotal === 1 ? 'vote' : 'votes'}`,
          summary.tueOnly,
          summary.tueTotal === 0 ? 'No votes' : 'No direct picks',
          summary.winner === 'Tuesday',
        )}
        ${renderGroup(
          'Wednesday',
          `${summary.wedTotal} ${summary.wedTotal === 1 ? 'vote' : 'votes'}`,
          summary.wedOnly,
          summary.wedTotal === 0 ? 'No votes' : 'No direct picks',
          summary.winner === 'Wednesday',
        )}
        ${
          summary.bothOnly.length > 0
            ? renderGroup('Either day', `+1 to both · ${summary.bothOnly.length}`, summary.bothOnly, '', false)
            : ''
        }
      </div>
    </div>
  `;
}

function renderPlacePollOptions(tw) {
  const totalNoon = tw.noonVotes.length;
  const myNoon = tw.noonVotes.find((v) => v.user_slug === state.bootstrap?.user?.slug)?.restaurant_id;
  const todayIso = getTodayCentralIso();
  return (tw.noonCandidates || [])
    .map((p) => {
      const voters = tw.noonVotes.filter((v) => v.restaurant_id === p.id);
      const pct = totalNoon ? Math.round((voters.length / totalNoon) * 100) : 0;
      const sel = myNoon === p.id;
      const ratingTxt = p.avg_rating != null ? `★ ${Number(p.avg_rating).toFixed(1)} · ` : '';
      const lastVisited = effectiveLastVisited(p, todayIso);
      const reviewBar = hasEbReview(p)
        ? `<div class="vote-option-review-bar">
             <span class="eb-review-meta">${p.eb_review_date ? `Reviewed ${esc(fmtShortDate(p.eb_review_date))}` : 'Wichita By E.B.'}</span>
             <a class="eb-review-link" href="${esc(p.eb_review_url)}" target="_blank" rel="noopener">E.B. Review ↗</a>
           </div>`
        : '';
      return `
        <div class="vote-option-item">
          <button class="vote-option ${sel ? 'selected' : ''}" data-action="vote-noon" data-place-id="${p.id}">
            <div class="vote-fill" style="width:${pct}%"></div>
            <div class="vote-inner">
              <div>
                <div class="vote-main">${esc(p.name)}</div>
                <div class="vote-meta">${ratingTxt}${p.visit_count} past visits · ${lastVisited ? `Last ${fmtShortDate(lastVisited)}` : 'In the books'}${p.address ? ` · ${esc(p.address)}` : ''}</div>
              </div>
              <div style="display:flex;align-items:center;gap:8px;">
                ${voters.map((v) => avatarHtml(v.user_slug, v.user_slug, 'sm')).join('')}
                <span class="vote-count">${voters.length}</span>
              </div>
            </div>
          </button>
          ${reviewBar}
        </div>
      `;
    })
    .join('');
}

function renderWeekView() {
  const b = state.bootstrap;
  const tw = b.thisWeek;
  if (!tw) {
    return `<div class="card"><h2>No active week scheduled</h2><p class="hero-sub">Check History or Crew rotation.</p></div>`;
  }

  const d = tw.dinner;
  const me = b.user;
  const isHost = d.host_slug === me.slug;
  if (state.nightReasonDinnerId !== d.id) {
    state.nightReasonDinnerId = d.id;
    state.nightReasonDraft = null;
  }
  if (state.rsvpExcuseDinnerId !== d.id) {
    state.rsvpExcuseDinnerId = d.id;
    state.rsvpExcuseDraft = null;
  }
  if (state.extraGuestNamesDinnerId !== d.id) {
    state.extraGuestNamesDinnerId = d.id;
    state.extraGuestNamesDraft = null;
  }
  if (state.commentDinnerId !== d.id) {
    state.commentDinnerId = d.id;
    state.commentDraft = '';
    state.replyToCommentId = null;
    state.replyToAuthorName = '';
    state.replyToSnippet = '';
  }
  const tueCount = tw.nightVotes.filter((v) => v.choice === 'tuesday' || v.choice === 'both').length;
  const wedCount = tw.nightVotes.filter((v) => v.choice === 'wednesday' || v.choice === 'both').length;
  const bothCount = tw.nightVotes.filter((v) => v.choice === 'both').length;
  const totalNightVoters = tw.nightVotes.length;
  const totalNight = totalNightVoters;
  const myNightRow = tw.nightVotes.find((v) => v.user_slug === me.slug);
  const myNight = myNightRow?.choice;
  const savedNightReason = (myNightRow?.reason || '').trim();
  const draftNightReason = state.nightReasonDraft !== null ? state.nightReasonDraft : (myNightRow?.reason || '');
  const myRsvpRow = tw.rsvps.find((v) => v.user_slug === me.slug);
  const myRsvp = myRsvpRow?.status;
  const savedRsvpExcuse = (myRsvpRow?.note || '').trim();
  const draftRsvpExcuse = state.rsvpExcuseDraft !== null ? state.rsvpExcuseDraft : (myRsvpRow?.note || '');
  const savedExtraGuestNames = (myRsvpRow?.extra_guest_names || '').trim();
  const draftExtraGuestNames =
    state.extraGuestNamesDraft !== null ? state.extraGuestNamesDraft : (myRsvpRow?.extra_guest_names || '');

  const isCancelled = d.status === 'cancelled';
  const nightOpen = !isCancelled && !d.night_locked_at && (d.status === 'scheduled' || d.status === 'night_poll');
  const hasPlacePoll = !d.restaurant_id && (tw.noonCandidates || []).length >= 2;
  const hasPickedPlace = Boolean(d.restaurant_id && tw.place);
  const tueDate = dateForWeekdayInIsoWeek(d.dinner_date, 'Tuesday');
  const wedDate = dateForWeekdayInIsoWeek(d.dinner_date, 'Wednesday');

  let statusPill = `<span class="badge badge-red">Night vote open</span>`;
  if (isCancelled) {
    statusPill = `<span class="badge badge-red">✕ Cancelled</span>`;
  } else if (nightOpen) {
    if (d.status === 'scheduled') {
      if (hasPickedPlace) statusPill = `<span class="badge badge-ok">Place set · Night vote open</span>`;
      else if (hasPlacePoll) statusPill = `<span class="badge badge-red">Early vote + Place poll</span>`;
      else statusPill = `<span class="badge badge-muted">Early vote · Opens Sun 10 AM</span>`;
    } else if (hasPickedPlace) {
      statusPill = `<span class="badge badge-ok">Place set · Night vote open</span>`;
    } else if (hasPlacePoll) {
      statusPill = `<span class="badge badge-red">Night + Place polls open</span>`;
    }
  } else {
    if (d.status === 'awaiting_pick') statusPill = `<span class="badge badge-muted">Waiting on ${esc(d.host_label)}</span>`;
    if (d.status === 'noon_vote') {
      statusPill =
        d.chosen_via === 'host_poll'
          ? `<span class="badge badge-red">Host place poll</span>`
          : `<span class="badge badge-red">Noon rule · Closes 4:00 PM</span>`;
    }
    if (d.status === 'place_locked') statusPill = `<span class="badge badge-ok">✓ Confirmed</span>`;
  }

  let bodyHtml = '';
  let locationCardHtml = '';

  if (isCancelled) {
    const cancelledByUser = (b.users || []).find((x) => x.slug === d.cancelled_by);
    const cancelledByName = cancelledByUser?.name || d.cancelled_by || 'Crew';
    const reasonQuote = d.cancel_reason ? ` — “${esc(d.cancel_reason)}”` : '';
    bodyHtml = `
      <h1 class="hero-title">Man Night Cancelled</h1>
      <p class="hero-sub">${esc(d.day_of_week)} · ${fmtDate(d.dinner_date)} · Cancelled by ${esc(cancelledByName)}${reasonQuote}</p>
      <div class="host-strip">
        ${avatarHtml(d.host_slug, d.host_label, 'lg')}
        <div class="host-strip-text">
          <strong>${esc(d.host_label)}’s turn moved to next week</strong>
          <span>Rotation order stayed intact. Crew was notified and calendar updated.</span>
        </div>
      </div>
      <div class="btn-row">
        <button class="btn btn-primary" data-action="restore-night" data-dinner-id="${d.id}">Restore night</button>
      </div>
    `;
  } else if (nightOpen) {
    const tuePct = totalNight ? Math.round((tueCount / totalNight) * 100) : 0;
    const wedPct = totalNight ? Math.round((wedCount / totalNight) * 100) : 0;
    const bothPct = totalNight ? Math.round((bothCount / totalNight) * 100) : 0;
    const renderVoterAvatars = (choice) =>
      tw.nightVotes
        .filter((v) => v.choice === choice || (choice !== 'both' && v.choice === 'both'))
        .map((v) => {
          const u = (b.users || []).find((x) => x.slug === v.user_slug);
          const voterName = v.user_name || u?.name || v.user_slug;
          const tip = v.reason ? `${voterName}: ${v.reason}` : voterName;
          return avatarHtml(v.user_slug, voterName, 'sm', tip);
        })
        .join('');
    const renderBothOnlyAvatars = () =>
      tw.nightVotes
        .filter((v) => v.choice === 'both')
        .map((v) => {
          const u = (b.users || []).find((x) => x.slug === v.user_slug);
          const voterName = v.user_name || u?.name || v.user_slug;
          const tip = v.reason ? `${voterName}: ${v.reason}` : voterName;
          return avatarHtml(v.user_slug, voterName, 'sm', tip);
        })
        .join('');
    const tueVoters = renderVoterAvatars('tuesday');
    const wedVoters = renderVoterAvatars('wednesday');
    const bothVoters = renderBothOnlyAvatars();

    const myDayLabel = myNight === 'tuesday' ? 'Tuesday' : myNight === 'wednesday' ? 'Wednesday' : 'Either day';
    const otherDayLabel = myNight === 'tuesday' ? 'Wednesday' : myNight === 'wednesday' ? 'Tuesday' : 'a specific';
    const reasonBoxHtml = myNight
      ? `
        <div class="night-reason-box">
          <div class="night-reason-label">
            <span>Why ${myDayLabel}? <span style="font-weight:500;color:var(--muted);">(optional · visible to crew)</span></span>
            ${savedNightReason ? '<span class="badge badge-ok">✓ Shared</span>' : ''}
          </div>
          <div class="night-reason-form">
            <input id="night-vote-reason" class="input" type="text" maxlength="200" placeholder="Add a reason for ${myDayLabel} (e.g. flexible this week)…" value="${esc(draftNightReason)}" />
            <button type="button" class="btn btn-primary btn-sm" data-action="save-night-reason">${savedNightReason ? 'Update' : 'Save reason'}</button>
            ${savedNightReason ? '<button type="button" class="btn btn-outline btn-sm" data-action="clear-night-reason">Clear</button>' : ''}
          </div>
        </div>
      `
      : '';

    bodyHtml = `
      <h1 class="hero-title">Tuesday or Wednesday?</h1>
      <p class="hero-sub">${
        d.status === 'scheduled'
          ? `Early voting open · Official poll Sunday 10:00 AM · Locks Tuesday 12:00 PM · Tuesday wins ties · ${fmtTime(d.start_time)}`
          : `Locks Tuesday at 12:00 PM · Tuesday wins ties · ${fmtTime(d.start_time)}`
      }</p>
      <div class="vote-list">
        <button class="vote-option ${myNight === 'tuesday' ? 'selected' : ''}" data-action="vote-night" data-choice="tuesday">
          <div class="vote-fill" style="width:${tuePct}%"></div>
          <div class="vote-inner">
            <div>
              <div class="vote-main">Tuesday · ${fmtShortDate(tueDate)}</div>
              <div class="vote-meta">Preferred default (76% of weeks since 2025)</div>
            </div>
            <div style="display:flex;align-items:center;gap:8px;">
              ${tueVoters}
              <span class="vote-count">${tueCount}</span>
            </div>
          </div>
        </button>
        <button class="vote-option ${myNight === 'wednesday' ? 'selected' : ''}" data-action="vote-night" data-choice="wednesday">
          <div class="vote-fill" style="width:${wedPct}%"></div>
          <div class="vote-inner">
            <div>
              <div class="vote-main">Wednesday · ${fmtShortDate(wedDate)}</div>
              <div class="vote-meta">Traditional Man Night backup</div>
            </div>
            <div style="display:flex;align-items:center;gap:8px;">
              ${wedVoters}
              <span class="vote-count">${wedCount}</span>
            </div>
          </div>
        </button>
        <button class="vote-option ${myNight === 'both' ? 'selected' : ''}" data-action="vote-night" data-choice="both">
          <div class="vote-fill" style="width:${bothPct}%"></div>
          <div class="vote-inner">
            <div>
              <div class="vote-main">Either day · Can do both</div>
              <div class="vote-meta">Flexible · Adds +1 to both Tuesday and Wednesday</div>
            </div>
            <div style="display:flex;align-items:center;gap:8px;">
              ${bothVoters}
              <span class="vote-count">${bothCount}</span>
            </div>
          </div>
        </button>
      </div>
      ${reasonBoxHtml}
      ${renderNightVoteReasons(tw.nightVotes, 'Crew vote reasons')}
      <div class="btn-row" style="margin-top:12px;">
        <button class="btn btn-outline btn-sm" data-action="open-change-night" data-dinner-id="${d.id}">${
          wedCount > tueCount ? 'Switch / lock Wednesday' : 'Change / lock night'
        }</button>
      </div>
    `;

    if (hasPickedPlace) {
      const p = tw.place;
      locationCardHtml = `
        <section class="card">
          <div class="card-kicker">
            <span>Location · ${esc(d.host_label)}’s pick</span>
            <span class="badge badge-ok">Spot set</span>
          </div>
          <h2 class="hero-title" style="font-size:24px;">${esc(p.name)}</h2>
          <p class="hero-sub">${p.avg_rating != null ? `<span class="badge badge-star tabular" style="margin-right:6px;">★ ${Number(p.avg_rating).toFixed(1)}</span>` : ''}${p.visit_count ? `${p.visit_count} prior visits · ` : ''}Picked ${d.chosen_via === 'host_poll' ? `via ${esc(d.host_label)}’s poll` : `in advance by ${esc(d.host_label)}`} · Tue/Wed vote open</p>
          <div style="font-size:13px;color:var(--muted);">${esc(p.address || p.city)}</div>
          <div id="tonight-map" class="minimap"></div>
          <div class="btn-row">
            <a class="btn btn-primary" href="${esc(tw.directions_url)}" target="_blank" rel="noopener">Directions in Google Maps</a>
            ${hasEbReview(tw.place) ? `<a class="btn btn-outline" href="${esc(tw.place.eb_review_url)}" target="_blank" rel="noopener">E.B. Review ↗</a>` : ''}
            <button class="btn btn-outline" data-action="open-picker" data-dinner-id="${d.id}" data-day="${esc(d.day_of_week)}" data-host="${esc(d.host_label)}" data-date="${esc(d.dinner_date)}" data-night-open="1">Change place</button>
            <button class="btn btn-secondary" data-action="open-poll-builder" data-dinner-id="${d.id}">Switch to poll</button>
            <button class="btn btn-secondary" data-action="open-change-night" data-dinner-id="${d.id}">Change night</button>
            <button class="btn btn-secondary" data-action="open-change-time" data-dinner-id="${d.id}">Change time</button>
            <button class="btn btn-secondary" data-action="open-cancel-night" data-dinner-id="${d.id}">Cancel night</button>
          </div>
        </section>
      `;
    } else if (hasPlacePoll) {
      locationCardHtml = `
        <section class="card">
          <div class="card-kicker">
            <span>Location poll · ${esc(d.host_label)}’s shortlist</span>
            <span class="badge badge-red">${tw.noonCandidates.length} spots · Vote open</span>
          </div>
          <h2 class="hero-title" style="font-size:24px;">Where should we eat?</h2>
          <p class="hero-sub">Vote on the restaurant right alongside Tuesday/Wednesday. Host can lock the winner anytime.</p>
          <div class="vote-list">${renderPlacePollOptions(tw)}</div>
          <div class="btn-row" style="margin-top:12px;">
            <button class="btn btn-primary btn-sm" data-action="close-place-poll" data-dinner-id="${d.id}">Lock winning place</button>
            <button class="btn btn-outline btn-sm" data-action="open-poll-builder" data-dinner-id="${d.id}">Edit poll</button>
            <button class="btn btn-secondary btn-sm" data-action="open-picker" data-dinner-id="${d.id}" data-day="${esc(d.day_of_week)}" data-host="${esc(d.host_label)}" data-date="${esc(d.dinner_date)}" data-night-open="1">Pick 1 spot instead</button>
            <button class="btn btn-secondary btn-sm" data-action="open-change-night" data-dinner-id="${d.id}">Change night</button>
            <button class="btn btn-secondary btn-sm" data-action="open-change-time" data-dinner-id="${d.id}">Change time</button>
            <button class="btn btn-secondary btn-sm" data-action="open-cancel-night" data-dinner-id="${d.id}">Cancel night</button>
          </div>
        </section>
      `;
    } else {
      locationCardHtml = `
        <section class="card">
          <div class="card-kicker">
            <span>Location · ${esc(d.host_label)}’s turn</span>
            <span class="badge badge-muted">Open for host pick or poll</span>
          </div>
          <div class="host-strip">
            ${avatarHtml(d.host_slug, d.host_label, 'lg')}
            <div class="host-strip-text">
              <strong>${esc(d.host_label)} can set the spot or start a poll now</strong>
              <span>Picking or polling now keeps the Tuesday/Wednesday night vote open for everyone.</span>
            </div>
          </div>
          <div class="btn-row">
            <button class="btn btn-primary" data-action="open-picker" data-dinner-id="${d.id}" data-day="${esc(d.day_of_week)}" data-host="${esc(d.host_label)}" data-date="${esc(d.dinner_date)}" data-night-open="1">${isHost ? 'Pick a place' : `Pick for ${esc(d.host_label)}`}</button>
            <button class="btn btn-lucky" data-action="open-lucky" data-dinner-id="${d.id}" data-day="${esc(d.day_of_week)}" data-host="${esc(d.host_label)}" data-date="${esc(d.dinner_date)}" data-night-open="1">🎲 I’m Feeling Lucky</button>
            <button class="btn btn-outline" data-action="open-poll-builder" data-dinner-id="${d.id}">Create place poll</button>
            <button class="btn btn-secondary" data-action="open-pass-swap">Pass / Swap turn</button>
            <button class="btn btn-secondary" data-action="open-change-night" data-dinner-id="${d.id}">Change night</button>
            <button class="btn btn-secondary" data-action="open-change-time" data-dinner-id="${d.id}">Change time</button>
            <button class="btn btn-secondary" data-action="open-cancel-night" data-dinner-id="${d.id}">Cancel night</button>
          </div>
        </section>
      `;
    }
  } else if (d.status === 'awaiting_pick') {
    bodyHtml = `
      <h1 class="hero-title">Waiting on ${esc(d.host_label)}</h1>
      <p class="hero-sub">${esc(d.day_of_week)} · ${fmtDate(d.dinner_date)} · ${fmtTime(d.start_time)}. If nothing is picked by 12:00 PM on ${esc(d.day_of_week)}, the app draws 4 random places (skipping last 8 weeks).</p>
      <div class="host-strip">
        ${avatarHtml(d.host_slug, d.host_label, 'lg')}
        <div class="host-strip-text">
          <strong>${esc(d.host_label)} is on the clock</strong>
          <span>${tw.rsvps.filter((r) => r.status === 'in').length || '0'} crew RSVP’d in so far</span>
        </div>
      </div>
      <div class="btn-row">
        <button class="btn btn-primary" data-action="open-picker" data-dinner-id="${d.id}" data-day="${esc(d.day_of_week)}" data-host="${esc(d.host_label)}" data-date="${esc(d.dinner_date)}">${isHost ? 'Pick the restaurant' : `Choose place for ${esc(d.host_label)}`}</button>
        <button class="btn btn-lucky" data-action="open-lucky" data-dinner-id="${d.id}" data-day="${esc(d.day_of_week)}" data-host="${esc(d.host_label)}" data-date="${esc(d.dinner_date)}">🎲 I’m Feeling Lucky</button>
        <button class="btn btn-outline" data-action="open-poll-builder" data-dinner-id="${d.id}">Create place poll</button>
        <button class="btn btn-secondary" data-action="open-pass-swap">Pass / Swap turn</button>
        <button class="btn btn-secondary" data-action="open-change-night" data-dinner-id="${d.id}">Change night</button>
        <button class="btn btn-secondary" data-action="open-change-time" data-dinner-id="${d.id}">Change time</button>
        <button class="btn btn-secondary" data-action="open-cancel-night" data-dinner-id="${d.id}">Cancel night</button>
      </div>
      ${renderNightVoteResults(tw.nightVotes, d.day_of_week)}
    `;
  } else if (d.status === 'noon_vote') {
    const isHostPoll = d.chosen_via === 'host_poll';
    bodyHtml = `
      <h1 class="hero-title">${isHostPoll ? `${esc(d.host_label)}’s place poll — vote for one` : `${esc(d.host_label)} didn’t pick. Vote for one.`}</h1>
      <p class="hero-sub">${
        isHostPoll
          ? `For ${esc(d.day_of_week)} · ${fmtDate(d.dinner_date)} · ${fmtTime(d.start_time)}. Host can lock the winner anytime.`
          : `For ${esc(d.day_of_week)} · ${fmtDate(d.dinner_date)} · ${fmtTime(d.start_time)}. 4 random spots from history (none visited in last 8 weeks). Closes 4:00 PM; ties break at random.`
      }</p>
      <div class="vote-list">${renderPlacePollOptions(tw)}</div>
      <div class="btn-row" style="margin-top:12px;">
        <button class="btn btn-primary btn-sm" data-action="close-place-poll" data-dinner-id="${d.id}">Lock winning place</button>
        <button class="btn btn-outline btn-sm" data-action="open-poll-builder" data-dinner-id="${d.id}">Edit poll</button>
        <button class="btn btn-secondary btn-sm" data-action="open-picker" data-dinner-id="${d.id}" data-day="${esc(d.day_of_week)}" data-host="${esc(d.host_label)}" data-date="${esc(d.dinner_date)}">Pick 1 place directly</button>
        <button class="btn btn-secondary btn-sm" data-action="open-change-night" data-dinner-id="${d.id}">Change night</button>
        <button class="btn btn-secondary btn-sm" data-action="open-change-time" data-dinner-id="${d.id}">Change time</button>
        <button class="btn btn-secondary btn-sm" data-action="open-cancel-night" data-dinner-id="${d.id}">Cancel night</button>
      </div>
      ${renderNightVoteResults(tw.nightVotes, d.day_of_week)}
    `;
  } else if (d.status === 'place_locked' && tw.place) {
    const p = tw.place;
    const sourceLabel =
      d.chosen_via === 'noon_draw'
        ? 'Noon draw'
        : d.chosen_via === 'host_poll'
          ? `${esc(d.host_label)}’s poll`
          : esc(d.host_label);
    bodyHtml = `
      <h1 class="hero-title">${esc(p.name)}</h1>
      <p class="hero-sub">${esc(d.day_of_week)} · ${fmtDate(d.dinner_date)} · ${fmtTime(d.start_time)} · Picked via ${sourceLabel}${p.visit_count ? ` · ${p.visit_count} prior visits` : ''}${p.avg_rating != null ? ` · ★ ${Number(p.avg_rating).toFixed(1)}` : ''}</p>
      <div style="font-size:13px;color:var(--muted);">${esc(p.address || p.city)}</div>
      <div id="tonight-map" class="minimap"></div>
      <div class="btn-row">
        <a class="btn btn-primary" href="${esc(tw.directions_url)}" target="_blank" rel="noopener">Directions in Google Maps</a>
        ${hasEbReview(tw.place) ? `<a class="btn btn-outline" href="${esc(tw.place.eb_review_url)}" target="_blank" rel="noopener">E.B. Review ↗</a>` : ''}
        <button class="btn btn-outline" data-action="open-picker" data-dinner-id="${d.id}" data-day="${esc(d.day_of_week)}" data-host="${esc(d.host_label)}" data-date="${esc(d.dinner_date)}">Change place</button>
        <button class="btn btn-secondary" data-action="open-poll-builder" data-dinner-id="${d.id}">Switch to poll</button>
        <button class="btn btn-secondary" data-action="open-change-night" data-dinner-id="${d.id}">Change night</button>
        <button class="btn btn-secondary" data-action="open-change-time" data-dinner-id="${d.id}">Change time</button>
        <button class="btn btn-secondary" data-action="open-cancel-night" data-dinner-id="${d.id}">Cancel night</button>
      </div>
      ${renderNightVoteResults(tw.nightVotes, d.day_of_week)}
    `;
  }

  // RSVP block
  const rsvpChips = tw.rsvps
    .map((r) => {
      const u = (b.users || []).find((x) => x.slug === r.user_slug);
      const displayName = r.user_name || u?.name || r.user_slug;
      const cls = r.status === 'in' ? 'ok' : r.status === 'late' ? 'late' : 'out';
      const label = r.status === 'in' ? 'In' : r.status === 'late' ? `Late ${r.eta_minutes || 15}m` : 'Sold out';
      const extra = r.status !== 'out' ? Math.max(0, Number(r.extra_guests) || 0) : 0;
      const extraNames = extra > 0 && r.extra_guest_names ? String(r.extra_guest_names).trim() : '';
      const extraLabel = extra > 0 ? (extraNames ? ` · +${extra} (${esc(extraNames)})` : ` · +${extra}`) : '';
      const recorderName =
        r.recorded_by && r.recorded_by !== r.user_slug
          ? r.recorded_by_name || (b.users || []).find((x) => x.slug === r.recorded_by)?.name || r.recorded_by
          : null;
      const byLabel = recorderName ? ` <span class="chip-by">· by ${esc(recorderName)}</span>` : '';
      const tipParts = [];
      if (extraNames) tipParts.push(`+${extra}: ${extraNames}`);
      if (r.note) tipParts.push(r.note);
      if (recorderName) tipParts.push(`Logged by ${recorderName}`);
      const tip = tipParts.length ? `${displayName}: ${tipParts.join(' · ')}` : `Update RSVP for ${displayName}`;
      return `<button type="button" class="chip chip-btn ${cls}" data-action="open-crew-rsvp-modal" data-dinner-id="${d.id}" data-focus-slug="${esc(r.user_slug)}" title="${esc(tip)}">${avatarHtml(r.user_slug, displayName, 'sm')} <span>${esc(displayName)} · ${label}${extraLabel}</span>${byLabel}</button>`;
    })
    .join('');

  const myExtraGuests =
    myRsvp === 'in' || myRsvp === 'late' ? Math.max(0, Number(myRsvpRow?.extra_guests) || 0) : 0;

  const hc = tw.headcount || {
    goingMembers: tw.rsvps.filter((r) => r.status === 'in' || r.status === 'late').length,
    extraGuests: tw.rsvps
      .filter((r) => r.status === 'in' || r.status === 'late')
      .reduce((sum, r) => sum + Math.max(0, Number(r.extra_guests) || 0), 0),
  };
  const totalGoing =
    typeof tw.headcount?.totalGoing === 'number' ? tw.headcount.totalGoing : hc.goingMembers + hc.extraGuests;
  const headcountBadge =
    totalGoing > 0
      ? `<span class="badge badge-ok tabular" style="margin-left:8px;">${totalGoing} going${hc.extraGuests > 0 ? ` (+${hc.extraGuests} extra)` : ''}</span>`
      : '';

  const extraGuestsHtml =
    myRsvp !== 'out'
      ? `
        <div class="rsvp-extra-row">
          <div style="min-width:0;">
            <div style="font-size:12px;font-weight:700;">Extra people <span style="font-weight:500;color:var(--muted);">(optional · included in 5-min headcount)</span></div>
          </div>
          <div class="extra-stepper" role="group" aria-label="Extra people count">
            <button type="button" class="stepper-btn" data-action="set-extra-guests" data-delta="-1" ${myExtraGuests <= 0 ? 'disabled' : ''} aria-label="Decrease extra people">−</button>
            <span class="stepper-val tabular">${myExtraGuests}</span>
            <button type="button" class="stepper-btn" data-action="set-extra-guests" data-delta="1" ${myExtraGuests >= 20 ? 'disabled' : ''} aria-label="Increase extra people">+</button>
            ${myExtraGuests > 0 ? '<button type="button" class="btn btn-outline btn-sm" data-action="set-extra-guests" data-value="0">Clear</button>' : ''}
          </div>
        </div>
        ${
          myExtraGuests > 0
            ? `
              <div class="rsvp-extra-names-box">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px;font-weight:700;margin-bottom:6px;">
                  <span>Guest name(s) <span style="font-weight:500;color:var(--muted);">(optional · visible to crew)</span></span>
                  ${savedExtraGuestNames ? '<span class="badge badge-ok">✓ Saved</span>' : ''}
                </div>
                <div class="rsvp-extra-names-row">
                  <input id="rsvp-extra-names" class="input" type="text" maxlength="200" placeholder="${myExtraGuests === 1 ? 'Who are you bringing? (e.g. Dave)' : 'Who are you bringing? (e.g. Dave, Mike)'}" value="${esc(draftExtraGuestNames)}" />
                  <button type="button" class="btn btn-outline btn-sm" data-action="save-extra-names">Save</button>
                </div>
              </div>
            `
            : ''
        }
      `
      : '';

  const rsvpExcuseHtml =
    myRsvp === 'out'
      ? `
        <div class="rsvp-excuse-box">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px;font-weight:700;margin-bottom:6px;">
            <span>Sellout excuse <span style="font-weight:500;color:var(--muted);">(optional · counts toward Crown of Shame)</span></span>
            ${savedRsvpExcuse ? '<span class="badge badge-ok">✓ Saved</span>' : ''}
          </div>
          <div class="rsvp-excuse-row">
            <input id="rsvp-out-note" class="input" type="text" maxlength="140" placeholder="Why are you selling out this week?" value="${esc(draftRsvpExcuse)}" />
            <button type="button" class="btn btn-outline btn-sm" data-action="save-rsvp-note">Save excuse</button>
          </div>
        </div>
      `
      : '';

  const rsvpCard = `
    <div class="card">
      <div class="card-kicker">
        <span>Attendance · ${fmtShortDate(d.dinner_date)}${headcountBadge}</span>
        <button class="link-btn" style="font-size:12px;" data-action="open-crew-rsvp-modal" data-dinner-id="${d.id}">RSVP for crew →</button>
      </div>
      <div class="btn-row">
        <button class="btn btn-sm ${myRsvp === 'in' ? 'btn-primary' : 'btn-outline'}" data-action="rsvp" data-status="in">I’m in</button>
        <button class="btn btn-sm ${myRsvp === 'late' ? 'btn-primary' : 'btn-outline'}" data-action="rsvp" data-status="late">Running 15m late</button>
        <button class="btn btn-sm ${myRsvp === 'out' ? 'btn-primary' : 'btn-outline'}" data-action="rsvp" data-status="out">Can’t make it</button>
      </div>
      ${extraGuestsHtml}
      ${rsvpExcuseHtml}
      ${rsvpChips ? `<div class="rsvp-grid">${rsvpChips}</div>` : `<p class="hero-sub" style="margin:10px 0 0;font-size:13px;">No RSVPs yet for ${fmtShortDate(d.dinner_date)}.</p>`}
    </div>
  `;

  const thisWeekComments = tw.comments || [];
  const taggableUsers = getTaggableUsers();
  const commentById = new Map(thisWeekComments.map((c) => [Number(c.id), c]));
  const rootComments = [];
  const repliesByParent = new Map();
  for (const c of thisWeekComments) {
    const parentId = c.parent_comment_id != null ? Number(c.parent_comment_id) : null;
    if (parentId && commentById.has(parentId)) {
      if (!repliesByParent.has(parentId)) repliesByParent.set(parentId, []);
      repliesByParent.get(parentId).push(c);
    } else {
      rootComments.push(c);
    }
  }
  const renderCommentCard = (c, isReply = false) => {
    const authorName = c.user_name || (b.users || []).find((x) => x.slug === c.user_slug)?.name || c.user_slug;
    const canDelete = c.user_slug === me.slug;
    return `
      <div class="comment-item${isReply ? ' is-reply' : ''}" data-comment-id="${Number(c.id)}">
        <div class="comment-item-head">
          <div class="comment-author">
            ${avatarHtml(c.user_slug, authorName, 'sm')}
            <span class="comment-author-name">${esc(authorName)}</span>
            <span class="comment-time">${esc(fmtCommentTime(c.created_at))}</span>
          </div>
          <div class="comment-item-actions">
            <button type="button" class="comment-reply-btn" data-action="reply-comment" data-comment-id="${Number(c.id)}" title="Reply to ${esc(authorName)}">Reply</button>
            ${canDelete ? `<button type="button" class="comment-del-btn" data-action="delete-comment" data-comment-id="${Number(c.id)}" title="Delete comment" aria-label="Delete comment">✕</button>` : ''}
          </div>
        </div>
        <div class="comment-body">${renderCommentBody(c.body)}</div>
      </div>
    `;
  };
  const activeReplyTarget = state.replyToCommentId ? commentById.get(Number(state.replyToCommentId)) : null;
  if (state.replyToCommentId && !activeReplyTarget) {
    state.replyToCommentId = null;
    state.replyToAuthorName = '';
    state.replyToSnippet = '';
  }
  const commentsListHtml = rootComments.length
    ? `<div class="comment-list">
        ${rootComments
          .map((c) => {
            const replies = repliesByParent.get(Number(c.id)) || [];
            const repliesHtml = replies.length
              ? `<div class="comment-replies">${replies.map((r) => renderCommentCard(r, true)).join('')}</div>`
              : '';
            return `<div class="comment-thread">${renderCommentCard(c, false)}${repliesHtml}</div>`;
          })
          .join('')}
      </div>`
    : `<p class="hero-sub" style="margin:0 0 10px;font-size:13px;">No comments yet — comments notify everyone unless you <span class="mention-tag">@Name</span> someone specific.</p>`;

  const replyBannerHtml = state.replyToCommentId
    ? `<div class="comment-reply-banner">
        <div class="comment-reply-banner-text">
          <span>↩️ Replying to <strong>${esc(state.replyToAuthorName)}</strong></span>
          ${state.replyToSnippet ? `<span class="comment-reply-preview">“${esc(state.replyToSnippet)}”</span>` : ''}
        </div>
        <button type="button" class="comment-del-btn" data-action="cancel-reply-comment" title="Cancel reply" aria-label="Cancel reply">✕</button>
      </div>`
    : '';

  const commentsCard = `
    <div class="card">
      <div class="card-kicker">
        <span>Crew comments${thisWeekComments.length ? ` (${thisWeekComments.length})` : ''}</span>
        <span style="font-size:11px;color:var(--muted);">Notifies everyone · @tag to ping specific crew</span>
      </div>
      ${commentsListHtml}
      <div class="comment-composer">
        ${replyBannerHtml}
        <div id="comment-mention-menu" class="mention-menu hidden" role="listbox" aria-label="Tag crew member"></div>
        <div class="comment-input-row">
          <textarea id="week-comment-input" class="textarea comment-textarea" rows="2" maxlength="500" placeholder="${esc(state.replyToCommentId ? `Reply to ${state.replyToAuthorName}…` : 'Add a comment… (e.g. See you guys there! or Get the Italian loafer! @Tyler)')}">${esc(state.commentDraft || '')}</textarea>
          <button type="button" class="btn btn-primary btn-sm" data-action="post-comment" data-dinner-id="${d.id}">${state.replyToCommentId ? 'Reply' : 'Post'}</button>
        </div>
        ${
          taggableUsers.length
            ? `<div class="comment-tag-bar">
                <span class="comment-tag-label">Tag:</span>
                ${taggableUsers.map((u) => `<button type="button" class="mention-chip" data-action="insert-mention" data-name="${esc(u.name)}">@${esc(u.name)}</button>`).join('')}
              </div>`
            : ''
        }
      </div>
    </div>
  `;

  const thisWeekPhotos = tw.photos || [];
  const weekPhotosCard = `
    <div class="card">
      <div class="card-kicker">
        <span>Meal photos${thisWeekPhotos.length ? ` (${thisWeekPhotos.length})` : ''}</span>
        <button class="btn btn-outline btn-sm" style="min-height:28px;padding:3px 10px;font-size:12px;" data-action="open-photo-upload" data-dinner-id="${d.id}">📷 Post meal photo</button>
      </div>
      ${
        thisWeekPhotos.length
          ? renderPhotoGallery(thisWeekPhotos, { returnDinnerId: d.id })
          : `<p class="hero-sub" style="margin:0;font-size:13px;">No meal pictures for this week yet — snap your plate or upload from your camera roll.</p>`
      }
    </div>
  `;

  // Last completed dinner rating prompt + memory refresher
  const lastCompleted = b.recentDinners?.[0];
  const lastRatings = b.lastDinnerRatings || [];
  const lastPhotos = b.lastDinnerPhotos || [];
  const myLastRating = lastRatings.find((r) => r.user_slug === me.slug);
  const lastPlaceTitle = lastCompleted
    ? lastCompleted.restaurant_name || lastCompleted.raw_location?.split(',')[0] || 'Place not set'
    : '';
  const lastPlaceAddr = lastCompleted ? lastCompleted.restaurant_address || lastCompleted.raw_location || '' : '';
  const lastAvg = lastCompleted?.dinner_avg_rating ?? lastCompleted?.restaurant_avg_rating;
  const lastRatingCount = lastCompleted?.rating_count || lastRatings.length || 0;
  const priorSpotsHtml = (b.recentDinners || [])
    .slice(1, 4)
    .map((r) => {
      const placeTxt = r.restaurant_name || r.raw_location?.split(',')[0] || 'Unlinked';
      const spotAvg = r.dinner_avg_rating ?? r.restaurant_avg_rating;
      const ratingBadge = spotAvg != null
        ? `<span class="badge badge-star tabular" style="padding:1px 6px;font-size:10px;margin-right:4px;">★ ${Number(spotAvg).toFixed(1)}</span>`
        : '';
      const placeEl = r.restaurant_id
        ? `<button class="link-btn" style="font-size:12px;" data-action="focus-place" data-place-id="${r.restaurant_id}">${esc(placeTxt)}</button>`
        : `<span style="color:var(--muted);">${esc(placeTxt)}</span>`;
      return `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:12px;padding:4px 0;">
          <span class="tabular" style="color:var(--muted);">${fmtShortDate(r.dinner_date)} · ${esc(r.host_label)}</span>
          <span style="text-align:right;font-weight:600;">${ratingBadge}${placeEl}</span>
        </div>
      `;
    })
    .join('');

  const lastPhotosHtml = lastPhotos.length
    ? `<div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--line);">
         <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:var(--muted);margin-bottom:6px;">Meal photos (${lastPhotos.length})</div>
         ${renderPhotoGallery(lastPhotos, { returnDinnerId: lastCompleted?.id })}
       </div>`
    : '';

  const lastReviewsHtml = lastRatings.length
    ? `<div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--line);">
         <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:var(--muted);margin-bottom:6px;">Crew reviews (${lastRatings.length})</div>
         <div class="review-list">${lastRatings.map((r) => renderReviewItem(r, false)).join('')}</div>
       </div>`
    : '';

  const rateCard = lastCompleted
    ? `
      <div class="card">
        <div class="card-kicker">
          <span>Last dinner</span>
          <div style="display:flex;align-items:center;gap:6px;">
            ${lastAvg != null ? `<span class="badge badge-star tabular">★ ${Number(lastAvg).toFixed(1)}${lastRatingCount ? ` (${lastRatingCount})` : ''}</span>` : ''}
            ${lastCompleted.dinner_avg_price != null ? `<span class="badge badge-price tabular" title="Average meal price">💵 ${fmtPrice(lastCompleted.dinner_avg_price)}</span>` : ''}
            ${
              lastCompleted.restaurant_id
                ? `<button class="badge badge-ok" style="border:0;cursor:pointer;" data-action="focus-place" data-place-id="${lastCompleted.restaurant_id}">View place →</button>`
                : `<button class="badge badge-red" style="border:0;cursor:pointer;" data-action="open-backfill" data-dinner-id="${lastCompleted.id}" data-date="${esc(lastCompleted.dinner_date)}">Set place →</button>`
            }
          </div>
        </div>
        <div style="font-weight:750;font-size:17px;margin-bottom:4px;">${esc(lastPlaceTitle)}</div>
        <div style="font-size:13px;color:var(--muted);margin-bottom:${lastPlaceAddr ? '3px' : '12px'};">
          ${esc(lastCompleted.day_of_week || 'Tuesday')}, ${fmtShortDate(lastCompleted.dinner_date)} · Hosted by ${esc(lastCompleted.host_label)}${lastCompleted.restaurant_visits ? ` · ${lastCompleted.restaurant_visits} visits` : ''}
        </div>
        ${lastPlaceAddr ? `<div style="font-size:12px;color:var(--muted);margin-bottom:12px;">${esc(lastPlaceAddr)}</div>` : ''}
        <div id="last-dinner-stars" class="star-row" style="margin-bottom:8px;">
          ${[1, 2, 3, 4, 5].map((n) => `<button type="button" class="star-btn ${state.ratingScore >= n ? 'on' : ''}" data-action="set-star" data-score="${n}">★</button>`).join('')}
        </div>
        ${myLastRating ? `<div style="font-size:12px;color:var(--ok);font-weight:600;margin-bottom:8px;">✓ Your review (${myLastRating.score}/5${myLastRating.price != null ? ` · ${fmtPrice(myLastRating.price)}` : ''}) is saved</div>` : ''}
        <div class="stack" style="gap:8px;">
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            <input id="rate-appetizer-input" class="input" style="min-height:36px;flex:1;min-width:140px;" placeholder="Appetizer (optional, e.g. Queso)" value="${esc(myLastRating?.appetizer || '')}" />
            <input id="rate-dish-input" class="input" style="min-height:36px;flex:1;min-width:140px;" placeholder="Standout dish / entrée (optional)" value="${esc(myLastRating?.dish || '')}" />
            <input id="rate-price-input" class="input" type="text" inputmode="decimal" style="min-height:36px;width:125px;" placeholder="Price (e.g. 24.50)" value="${myLastRating?.price != null ? esc(String(myLastRating.price)) : ''}" />
          </div>
          <textarea id="rate-comment-input" class="textarea" style="min-height:60px;" placeholder="Review note — food, vibe, would go back? (optional)">${esc(myLastRating?.comment || '')}</textarea>
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
            <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
              <button type="button" class="btn btn-sm btn-outline" data-action="open-photo-upload" data-dinner-id="${lastCompleted.id}" data-prefill-source="rate-dish-input">📷 Meal photo</button>
              <button type="button" class="btn btn-sm btn-outline" data-action="open-photo-upload" data-dinner-id="${lastCompleted.id}" data-prefill-source="rate-appetizer-input" data-prefill-type="appetizer">🥟 App photo</button>
            </div>
            <button class="btn btn-sm btn-primary" data-action="submit-rate" data-dinner-id="${lastCompleted.id}">${myLastRating ? 'Update review' : 'Post review'}</button>
          </div>
        </div>
        ${lastPhotosHtml}
        ${lastReviewsHtml}
        ${
          priorSpotsHtml
            ? `<div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--line);">
                 <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:var(--muted);margin-bottom:4px;">Recent spots</div>
                 ${priorSpotsHtml}
               </div>`
            : ''
        }
      </div>
    `
    : '';

  const upcomingRows = (b.upcoming || [])
    .slice(0, 4)
    .map((u) => {
      const isNightOpen = !u.night_locked_at;
      const pollIds = parsePollIds(u.noon_draw_ids);
      const nightFlag = isNightOpen ? '1' : '';
      let rightHtml = '';
      if (u.status === 'cancelled') {
        rightHtml = `
          <span class="badge badge-red"${u.cancel_reason ? ` title="${esc(u.cancel_reason)}"` : ''}>✕ Cancelled</span>
          <button class="link-btn" style="font-size:12px;" data-action="restore-night" data-dinner-id="${u.id}">Restore</button>
        `;
      } else if (u.restaurant_name) {
        const badge = isNightOpen
          ? `<span class="badge badge-ok" title="Spot set — Tue/Wed vote stays open">📍 ${esc(u.restaurant_name)} · Tue/Wed vote</span>`
          : `<span class="badge badge-ok" title="Locked in advance — no vote needed">✓ ${esc(u.restaurant_name)}</span>`;
        rightHtml = `
          ${badge}
          <button class="link-btn" style="font-size:12px;" data-action="open-picker" data-dinner-id="${u.id}" data-day="${esc(u.day_of_week)}" data-host="${esc(u.host_label)}" data-date="${esc(u.dinner_date)}" data-night-open="${nightFlag}">Change</button>
          <button class="link-btn" style="font-size:12px;" data-action="open-poll-builder" data-dinner-id="${u.id}">Poll</button>
          <button class="link-btn" style="font-size:12px;" data-action="open-pass-swap" data-dinner-id="${u.id}">Host</button>
          <button class="link-btn" style="font-size:12px;" data-action="open-change-night" data-dinner-id="${u.id}">Night</button>
          <button class="link-btn" style="font-size:12px;" data-action="open-change-time" data-dinner-id="${u.id}">Time</button>
          <button class="link-btn" style="font-size:12px;color:var(--muted);" data-action="open-cancel-night" data-dinner-id="${u.id}">Cancel</button>
        `;
      } else if (pollIds.length >= 2) {
        rightHtml = `
          <span class="badge badge-red">🗳 Poll (${pollIds.length} spots)</span>
          <button class="link-btn" style="font-size:12px;" data-action="open-poll-builder" data-dinner-id="${u.id}">Edit poll</button>
          <button class="link-btn" style="font-size:12px;" data-action="open-picker" data-dinner-id="${u.id}" data-day="${esc(u.day_of_week)}" data-host="${esc(u.host_label)}" data-date="${esc(u.dinner_date)}" data-night-open="${nightFlag}">Pick</button>
          <button class="link-btn" style="font-size:12px;" data-action="open-pass-swap" data-dinner-id="${u.id}">Host</button>
          <button class="link-btn" style="font-size:12px;" data-action="open-change-night" data-dinner-id="${u.id}">Night</button>
          <button class="link-btn" style="font-size:12px;" data-action="open-change-time" data-dinner-id="${u.id}">Time</button>
          <button class="link-btn" style="font-size:12px;color:var(--muted);" data-action="open-cancel-night" data-dinner-id="${u.id}">Cancel</button>
        `;
      } else {
        rightHtml = `
          <button class="btn btn-outline btn-sm" style="min-height:28px;padding:3px 10px;font-size:12px;" data-action="open-picker" data-dinner-id="${u.id}" data-day="${esc(u.day_of_week)}" data-host="${esc(u.host_label)}" data-date="${esc(u.dinner_date)}" data-night-open="${nightFlag}">Pick in advance</button>
          <button class="btn btn-lucky btn-sm" style="min-height:28px;padding:3px 10px;font-size:12px;" data-action="open-lucky" data-dinner-id="${u.id}" data-day="${esc(u.day_of_week)}" data-host="${esc(u.host_label)}" data-date="${esc(u.dinner_date)}" data-night-open="${nightFlag}">🎲 Lucky</button>
          <button class="btn btn-secondary btn-sm" style="min-height:28px;padding:3px 10px;font-size:12px;" data-action="open-poll-builder" data-dinner-id="${u.id}">Poll</button>
          <button class="link-btn" style="font-size:12px;" data-action="open-pass-swap" data-dinner-id="${u.id}">Host</button>
          <button class="link-btn" style="font-size:12px;" data-action="open-change-night" data-dinner-id="${u.id}">Night</button>
          <button class="link-btn" style="font-size:12px;" data-action="open-change-time" data-dinner-id="${u.id}">Time</button>
          <button class="link-btn" style="font-size:12px;color:var(--muted);" data-action="open-cancel-night" data-dinner-id="${u.id}">Cancel</button>
        `;
      }
      return `
        <div class="row-item" style="gap:10px;">
          <div style="display:flex;align-items:center;gap:10px;">
            ${avatarHtml(u.host_slug, u.host_label)}
            <div>
              <div style="font-weight:650;font-size:14px;">${esc(u.host_label)}</div>
              <div style="font-size:12px;color:var(--muted);">${esc(u.day_of_week)} · ${fmtShortDate(u.dinner_date)} · ${fmtTime(u.start_time)}</div>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:8px;justify-content:flex-end;flex-wrap:wrap;">
            ${rightHtml}
          </div>
        </div>
      `;
    })
    .join('');

  const hasNotificationSupport = 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window;
  const currentPerm = hasNotificationSupport ? Notification.permission : 'unsupported';
  const needsPushPrompt = hasNotificationSupport && currentPerm !== 'granted';

  let alertBannerHtml = '';
  if (isStandalonePwa() && needsPushPrompt) {
    alertBannerHtml = `
      <div class="install-banner" style="background:var(--accent-soft);border-color:#f7c7c9;">
        <div style="font-size:13px;line-height:1.4;">
          <strong>🔔 Turn on notifications on this device</strong>
          <div style="color:var(--muted);font-size:12px;">Get pinged when votes open, when a spot locks in, and 30 min before dinner.</div>
        </div>
        <div style="display:flex;align-items:center;gap:8px;">
          <button class="btn btn-primary btn-sm" data-action="enable-push">Enable notifications</button>
        </div>
      </div>
    `;
  } else if (!isStandalonePwa() && !state.installBannerDismissed) {
    alertBannerHtml = `
      <div class="install-banner">
        <div style="font-size:13px;line-height:1.4;">
          <strong>Get push alerts &amp; 1-tap access on your phone</strong>
          <div style="color:var(--muted);font-size:12px;">${isIosSafari() ? 'On iPhone: Tap Share ⎋ → Add to Home Screen to enable notifications.' : 'Install Man Night to your Home Screen for instant access &amp; reminders.'}</div>
        </div>
        <div style="display:flex;align-items:center;gap:8px;">
          ${state.deferredInstallPrompt ? `<button class="btn btn-primary btn-sm" data-action="trigger-native-install">Install App</button>` : ''}
          <button class="btn ${state.deferredInstallPrompt ? 'btn-outline' : 'btn-primary'} btn-sm" data-action="open-install-guide">${isIosSafari() ? 'How to install' : state.deferredInstallPrompt ? 'Steps' : 'iPhone / Android guide'}</button>
          <button class="icon-pill" style="height:28px;padding:0 9px;" data-action="dismiss-install-banner" title="Dismiss" aria-label="Dismiss">✕</button>
        </div>
      </div>
    `;
  }

  return `
    ${alertBannerHtml}
    <div class="week-grid">
      <div class="stack">
        <section class="card">
          <div class="card-kicker">
            <span>This week · ${esc(d.day_of_week)} ${fmtShortDate(d.dinner_date)}</span>
            ${statusPill}
          </div>
          ${bodyHtml}
        </section>
        ${locationCardHtml}
        ${!isCancelled ? rsvpCard : ''}
        ${commentsCard}
        ${!isCancelled ? weekPhotosCard : ''}
      </div>
      <aside class="stack">
        <section class="card">
          <div class="card-kicker">
            <span>Up next in rotation</span>
            <button class="link-btn" data-action="goto-tab" data-target="rotation">Manage rotation →</button>
          </div>
          <div class="list-clean">${upcomingRows}</div>
        </section>
        ${(() => {
          const spot = b.latestEbReviewed;
          if (!spot || !hasEbReview(spot)) return '';
          const statusPill = Number(spot.visit_count || 0) === 0
            ? '<span class="badge badge-untried">Untried</span>'
            : `<span class="badge badge-muted">${spot.visit_count}×${spot.avg_rating != null ? ` · ★ ${Number(spot.avg_rating).toFixed(1)}` : ''}</span>`;
          return `
            <section class="card">
              <div class="card-kicker">
                <span>Latest Wichita By E.B. Review</span>
                <span>${spot.eb_review_date ? esc(fmtShortDate(spot.eb_review_date)) : ''}</span>
              </div>
              <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
                <div class="eb-spotlight-title">${esc(spot.name)}</div>
                ${statusPill}
              </div>
              ${spot.cuisine ? `<div class="eb-review-meta" style="margin-top:2px;">${esc(spot.cuisine)}</div>` : ''}
              ${spot.eb_review_title ? `<div class="eb-spotlight-headline">“${esc(spot.eb_review_title)}”</div>` : ''}
              <div class="btn-row" style="margin-top:10px;">
                <a class="btn btn-sm btn-outline" href="${esc(spot.eb_review_url)}" target="_blank" rel="noopener">E.B. Review ↗</a>
                <button class="btn btn-sm btn-ghost" data-action="focus-place" data-place-id="${spot.id}" data-place-untried="${Number(spot.visit_count || 0) === 0 ? '1' : '0'}">View in Places →</button>
              </div>
            </section>
          `;
        })()}
        ${rateCard}
      </aside>
    </div>
  `;
}

function renderHistoryView() {
  const b = state.bootstrap;
  const hosts = ['', 'chuck', 'jacob', 'eric', 'tyler', 'heath', 'don', 'dan'];
  const hostPills = hosts
    .map((h) => {
      const label = h ? h.charAt(0).toUpperCase() + h.slice(1) : 'All';
      return `<button class="filter-pill ${state.historyHost === h ? 'active' : ''}" data-action="filter-host" data-host="${h}">${label}</button>`;
    })
    .join('');

  const grouped = new Map();
  for (const item of state.history) {
    const ml = monthLabel(item.dinner_date);
    if (!grouped.has(ml)) grouped.set(ml, []);
    grouped.get(ml).push(item);
  }

  let listHtml = '';
  for (const [month, items] of grouped.entries()) {
    listHtml += `<div class="month-heading">${esc(month)}</div><div class="card history-card">`;
    for (const d of items) {
      const ratingPill = d.rating_count > 0 && d.dinner_avg_rating != null
        ? `<button class="badge badge-star tabular" style="border:0;cursor:pointer;" data-action="open-review-modal" data-dinner-id="${d.id}">★ ${Number(d.dinner_avg_rating).toFixed(1)} (${d.rating_count})</button>`
        : '';
      const photoPill = d.photo_count > 0
        ? `<button class="badge badge-photo tabular" style="border:0;cursor:pointer;" data-action="open-review-modal" data-dinner-id="${d.id}">📷 ${d.photo_count}</button>`
        : '';
      const pricePill = d.dinner_avg_price != null
        ? `<button class="badge badge-price tabular" style="border:0;cursor:pointer;" data-action="open-review-modal" data-dinner-id="${d.id}" title="Average meal price">💵 ${fmtPrice(d.dinner_avg_price)}</button>`
        : '';
      const nightVotes = Array.isArray(d.night_votes) ? d.night_votes : [];
      const isVoteOpen = Boolean(state.expandedHistoryVoteIds[d.id]);
      const votePill = nightVotes.length > 0
        ? `<button class="badge badge-vote tabular" style="border:0;cursor:pointer;" data-action="toggle-history-votes" data-dinner-id="${d.id}" aria-expanded="${isVoteOpen ? 'true' : 'false'}" title="Show night vote breakdown">🗳 ${esc(summarizeNightVotes(nightVotes, d.day_of_week).shortLabel)} ${isVoteOpen ? '▴' : '▾'}</button>`
        : '';
      const placeCell = d.restaurant_id
        ? `<button class="link-btn" style="color:var(--ink);font-size:14px;text-align:left;" data-action="focus-place" data-place-id="${d.restaurant_id}">${esc(d.restaurant_name)}</button>
           ${d.restaurant_visits ? `<span style="font-size:12px;color:var(--muted);">(${d.restaurant_visits}×)</span>` : ''}
           ${ratingPill}${photoPill}${pricePill}${votePill}`
        : `<button class="link-btn" data-action="open-backfill" data-dinner-id="${d.id}" data-date="${esc(d.dinner_date)}">+ Add the place</button>
           ${ratingPill}${photoPill}${pricePill}${votePill}`;
      listHtml += `
        <div class="history-row${isVoteOpen ? ' has-vote-panel-open' : ''}">
          <div class="h-date tabular">${fmtDate(d.dinner_date)}</div>
          <div class="h-day">${esc(d.day_of_week.slice(0, 3))}</div>
          <div class="h-place">${placeCell}</div>
          <div class="h-meta">
            <div class="h-host">
              ${avatarHtml(d.host_slug, d.host_label, 'sm')}
              <span class="h-host-name">${esc(d.host_label)}</span>
            </div>
            <div class="h-actions">
              <button class="btn btn-outline btn-sm h-action-btn" data-action="open-photo-upload" data-dinner-id="${d.id}" title="Add meal photo" aria-label="Add meal photo">📷</button>
              <button class="btn btn-outline btn-sm h-action-btn" data-action="open-review-modal" data-dinner-id="${d.id}">${d.my_score != null ? `★ ${d.my_score} · Edit` : 'Rate'}</button>
            </div>
          </div>
        </div>
        ${
          isVoteOpen
            ? `<div class="history-vote-panel">${renderNightVoteResults(nightVotes, d.day_of_week, {
                kickerLabel: 'Night vote breakdown',
                compact: true,
              })}</div>`
            : ''
        }
      `;
    }
    listHtml += `</div>`;
  }

  if (!listHtml) {
    listHtml = `<div class="card muted-bg">No dinners matched your filter.</div>`;
  }

  const remaining = state.historyTotal - state.history.length;

  return `
    <div style="display:flex;align-items:baseline;justify-content:space-between;flex-wrap:wrap;gap:12px;margin-bottom:14px;">
      <div>
        <h1 class="hero-title" style="margin-bottom:2px;">History</h1>
        <p class="hero-sub" style="margin:0;">${state.historyTotal} dinners on the books · click any missing night to add the place</p>
      </div>
      ${state.historyPlaceId ? `<button class="btn btn-sm btn-outline" data-action="clear-place-filter">Clear place filter ✕</button>` : ''}
    </div>
    <div class="toolbar">
      <input id="history-search" class="input" style="min-width:240px;flex:1;" placeholder="Search place, host, address…" value="${esc(state.historyQuery)}" />
      <div class="filter-pills">${hostPills}</div>
    </div>
    ${listHtml}
    ${remaining > 0 ? `<div style="text-align:center;margin-top:18px;"><button class="btn btn-secondary" data-action="load-more-history">Show more (${remaining} left)</button></div>` : ''}
  `;
}

function isNewDiscovery(place) {
  if (!place || (place.visit_count || 0) > 0 || place.is_closed) return false;
  if (place.source === 'wichitabyeb_post') return true;
  return Boolean(place.discovered_at && String(place.discovered_at) >= '2025-01-01');
}

function placeMatchesQuery(place, term) {
  if (!term) return true;
  return (
    (place.name || '').toLowerCase().includes(term) ||
    (place.address || '').toLowerCase().includes(term) ||
    (place.city || '').toLowerCase().includes(term) ||
    (place.cuisine || '').toLowerCase().includes(term)
  );
}

function getFilteredPlaces() {
  const q = state.placesQuery.trim().toLowerCase();
  const todayIso = getTodayCentralIso();
  const cutoffTwoYearsAgo = new Date(Date.now() - 365 * 2 * 86400000).toISOString().slice(0, 10);
  let list = [...state.places];

  if (state.placesFilter === 'all') {
    if (!q) {
      list = list.filter((p) => (p.visit_count || 0) > 0);
    }
  } else if (state.placesFilter === 'untried') {
    list = list.filter((p) => (p.visit_count || 0) === 0 && !p.is_closed);
  } else if (state.placesFilter === 'closed') {
    list = list.filter((p) => Boolean(p.is_closed));
  } else if (state.placesFilter === 'ten_plus') {
    list = list.filter((p) => (p.visit_count || 0) >= 10);
  } else if (state.placesFilter === 'regulars') {
    list = list.filter((p) => (p.visit_count || 0) >= 5);
  } else if (state.placesFilter === 'comeback') {
    list = list.filter((p) => {
      if (p.is_closed) return false;
      const lv = effectiveLastVisited(p, todayIso);
      return (p.visit_count || 0) >= 3 && lv && lv <= cutoffTwoYearsAgo;
    });
  } else if (state.placesFilter === 'one_hit') {
    list = list.filter((p) => (p.visit_count || 0) === 1);
  } else if (state.placesFilter === 'reviewed') {
    list = list.filter((p) => (p.rating_count || 0) > 0 || p.avg_rating != null);
  } else if (state.placesFilter === 'photos') {
    list = list.filter((p) => (p.photo_count || 0) > 0);
  } else if (state.placesFilter === 'priced') {
    list = list.filter((p) => p.avg_meal_price != null);
  }

  if (q) {
    list = list.filter((p) => placeMatchesQuery(p, q));
  }
  if (state.placesSort === 'rating') {
    list.sort(
      (a, b) =>
        ((b.avg_rating ?? -1) - (a.avg_rating ?? -1)) ||
        ((b.rating_count ?? 0) - (a.rating_count ?? 0)) ||
        (b.visit_count - a.visit_count) ||
        a.name.localeCompare(b.name),
    );
  } else if (state.placesSort === 'price') {
    list.sort(
      (a, b) =>
        ((b.avg_meal_price ?? -1) - (a.avg_meal_price ?? -1)) ||
        (b.visit_count - a.visit_count) ||
        a.name.localeCompare(b.name),
    );
  } else if (state.placesSort === 'recent') {
    list.sort((a, b) => {
      const aDate = effectiveLastVisited(a, todayIso) || a.discovered_at || '';
      const bDate = effectiveLastVisited(b, todayIso) || b.discovered_at || '';
      return bDate.localeCompare(aDate) || (b.visit_count - a.visit_count) || a.name.localeCompare(b.name);
    });
  } else if (state.placesSort === 'eb_recent') {
    list.sort((a, b) => {
      const aHas = hasEbReview(a) ? 1 : 0;
      const bHas = hasEbReview(b) ? 1 : 0;
      if (bHas !== aHas) return bHas - aHas;
      const aDate = aHas ? a.eb_review_date || '' : '';
      const bDate = bHas ? b.eb_review_date || '' : '';
      return bDate.localeCompare(aDate) || (b.id - a.id);
    });
  } else if (state.placesSort === 'alpha') {
    list.sort((a, b) => a.name.localeCompare(b.name));
  } else if (state.placesFilter === 'untried') {
    list.sort(
      (a, b) =>
        Number(isNewDiscovery(b)) - Number(isNewDiscovery(a)) ||
        (b.discovered_at || '').localeCompare(a.discovered_at || '') ||
        a.name.localeCompare(b.name),
    );
  } else if (state.placesFilter === 'closed') {
    list.sort(
      (a, b) =>
        (b.visit_count - a.visit_count) ||
        (b.closed_at || '').localeCompare(a.closed_at || '') ||
        a.name.localeCompare(b.name),
    );
  } else {
    list.sort((a, b) => (b.visit_count - a.visit_count) || a.name.localeCompare(b.name));
  }
  return list;
}

function renderSelectedPlacePhotosHtml(place, cached) {
  const photos = cached?.photos || [];
  if (!cached) return '';
  if (!photos.length) return '';
  return `
    <div style="margin-bottom:12px;">
      <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:var(--muted);margin-bottom:6px;">Meal photos (${photos.length})</div>
      ${renderPhotoGallery(photos, { showDate: true })}
    </div>
  `;
}

function renderPriceTrackerHtml(place, cached) {
  const stats = cached?.priceStats || cached?.place?.price_stats || place?.price_stats;
  if (!stats || !stats.history || !stats.history.length) return '';
  const avg = stats.avg_price != null ? fmtPrice(stats.avg_price) : '';
  let trendHtml = '';
  if (stats.price_change != null) {
    if (stats.price_change > 0) {
      trendHtml = `<span class="price-trend-tag up" title="Price increase across recorded visits">📈 +${fmtPrice(stats.price_change)} (+${stats.price_change_pct}%)</span>`;
    } else if (stats.price_change < 0) {
      trendHtml = `<span class="price-trend-tag down" title="Price decrease across recorded visits">📉 -${fmtPrice(Math.abs(stats.price_change))} (${stats.price_change_pct}%)</span>`;
    } else {
      trendHtml = `<span class="price-trend-tag same" title="Price steady across recorded visits">Flat (0%)</span>`;
    }
  }

  const pills = stats.history
    .map((h) => {
      const p = fmtPrice(h.avg_price);
      return `<span class="price-history-pill" title="${esc(h.host_label)}'s night"><strong>${fmtShortDate(h.dinner_date)}</strong>: ${p}</span>`;
    })
    .join('<span style="color:var(--muted);font-size:10px;">→</span>');

  return `
    <div class="price-tracker-card">
      <div class="price-tracker-header">
        <span class="price-tracker-title">💵 Meal Price &amp; Inflation Tracker</span>
        <div style="display:flex;align-items:center;gap:6px;">
          ${avg ? `<span class="badge badge-price tabular">Avg: ${avg}</span>` : ''}
          ${trendHtml}
        </div>
      </div>
      ${stats.history.length > 1 ? `<div class="price-history-row">${pills}</div>` : `<div style="font-size:12px;color:var(--muted);">First visit recorded at ${fmtPrice(stats.history[0]?.avg_price)} on ${fmtShortDate(stats.history[0]?.dinner_date)}. Rate future visits to track price increases over time.</div>`}
    </div>
  `;
}

function canUploadPhotoForPlace(place, cached) {
  const hasVisits = (cached?.visits || []).length > 0;
  const activeMatches = Number(state.bootstrap?.thisWeek?.dinner?.restaurant_id || 0) === Number(place?.id || 0);
  return hasVisits || activeMatches;
}

function renderStandoutFoodPills(reviews) {
  if (!reviews || !reviews.length) return '';
  const apps = [...new Set(reviews.map((r) => r.appetizer?.trim()).filter(Boolean))];
  const dishes = [...new Set(reviews.map((r) => r.dish?.trim()).filter(Boolean))];
  if (!apps.length && !dishes.length) return '';
  return `
    <div style="margin-bottom:10px;padding:8px 10px;background:var(--bg);border:1px solid var(--line);border-radius:8px;">
      <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:var(--muted);margin-bottom:4px;">Crew standout food &amp; appetizers</div>
      <div style="display:flex;flex-wrap:wrap;gap:4px;">
        ${apps.map((a) => `<span class="review-appetizer" style="margin:0;">🥟 ${esc(a)}</span>`).join('')}
        ${dishes.map((d) => `<span class="review-dish" style="margin:0;">🍽️ ${esc(d)}</span>`).join('')}
      </div>
    </div>
  `;
}

function renderSelectedPlaceCard(selected) {
  if (!selected) return '';
  const cached = state.placeReviews[selected.id];
  const place = cached?.place || selected;
  const lastVisited = effectiveLastVisited(place);
  const ratingCount = place.rating_count ?? (cached?.reviews?.length ?? 0);
  const gmaps = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(place.address || place.name)}`;
  const ratingBadgeHtml =
    place.avg_rating != null
      ? `<span class="badge badge-star tabular">★ ${Number(place.avg_rating).toFixed(1)} · ${ratingCount} ${ratingCount === 1 ? 'review' : 'reviews'}</span>`
      : `<span class="badge badge-muted">No reviews yet</span>`;
  const visits = cached?.visits || [];
  const targetVisit = visits.find((v) => v.my_score != null) || visits[0] || null;
  const rateBtnHtml = targetVisit
    ? `<button id="selected-place-rate-btn" class="btn btn-sm btn-outline" data-action="open-review-modal" data-dinner-id="${targetVisit.id}">${targetVisit.my_score != null ? 'Edit review' : '+ Write review'}</button>`
    : '';
  const photoBtnHtml = canUploadPhotoForPlace(place, cached)
    ? `<button class="btn btn-sm btn-outline" data-action="open-place-photo-upload" data-place-id="${place.id}">📷 Add photo</button>`
    : '';
  const photosBody = renderSelectedPlacePhotosHtml(place, cached);
  const reviewsBody = cached
    ? cached.reviews?.length
      ? `${renderStandoutFoodPills(cached.reviews)}<div class="review-list">${cached.reviews.map((r) => renderReviewItem(r, true)).join('')}</div>`
      : `<div style="font-size:13px;color:var(--muted);">No crew reviews yet for this spot.</div>`
    : `<div style="font-size:13px;color:var(--muted);">Loading reviews &amp; photos…</div>`;

  const closedBannerHtml = place.is_closed
    ? `<div class="closed-banner">
         <strong>Closed</strong>${place.closed_at ? ` · ${fmtDate(place.closed_at)}` : ''}${place.closed_reason ? ` — ${esc(place.closed_reason)}` : ''}
         ${place.closed_source_url ? ` · <a href="${esc(place.closed_source_url)}" target="_blank" rel="noopener">Wichita By E.B. report ↗</a>` : ''}
       </div>`
    : '';
  const statusPills = [
    place.is_closed ? '<span class="badge badge-closed">Closed</span>' : '',
    isNewDiscovery(place) ? '<span class="badge badge-new">New</span>' : !(place.visit_count || 0) && !place.is_closed ? '<span class="badge badge-untried">Untried</span>' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const ebBtnHtml = hasEbReview(place)
    ? `<a class="btn btn-sm btn-outline" href="${esc(place.eb_review_url)}" target="_blank" rel="noopener">Wichita By E.B. Review ↗</a>`
    : '';
  const ebReviewSnippetHtml =
    hasEbReview(place) && (place.eb_review_date || place.eb_review_title)
      ? `<div class="eb-review-meta" style="margin-bottom:8px;">
           ${place.eb_review_date ? `Wichita By E.B. review (${esc(fmtDate(place.eb_review_date))})` : 'Wichita By E.B. review'}${place.eb_review_title ? `: “${esc(place.eb_review_title)}”` : ''}
         </div>`
      : '';

  return `
    <section class="card">
      <div class="card-kicker">
        <span>Selected spot ${statusPills}</span>
        <span id="selected-place-rating-badge">${ratingBadgeHtml}</span>
      </div>
      ${closedBannerHtml}
      <div style="font-weight:750;font-size:18px;line-height:1.2;">${esc(place.name)}</div>
      ${place.cuisine ? `<div class="place-cuisine">${esc(place.cuisine)}</div>` : ''}
      <div style="font-size:13px;color:var(--muted);margin-top:3px;">
        ${place.visit_count} ${place.visit_count === 1 ? 'visit' : 'visits'}${lastVisited ? ` · Last ${fmtDate(lastVisited)}` : place.discovered_at ? ` · Added ${fmtDate(place.discovered_at)}` : ''}
      </div>
      <div style="font-size:12px;color:var(--muted);margin-top:2px;margin-bottom:${ebReviewSnippetHtml ? '4px' : '10px'};">${esc(place.address || place.city)}</div>
      ${ebReviewSnippetHtml}
      <div class="btn-row" style="margin-bottom:12px;">
        <a class="btn btn-sm btn-primary" href="${esc(gmaps)}" target="_blank" rel="noopener">Directions ↗</a>
        ${ebBtnHtml}
        ${place.visit_count > 0 ? `<button class="btn btn-sm btn-outline" data-action="filter-place-history" data-place-id="${place.id}">Visit history →</button>` : ''}
        <span id="selected-place-rate-wrap">${rateBtnHtml}${photoBtnHtml}</span>
      </div>
      <div id="selected-place-prices">${renderPriceTrackerHtml(place, cached)}</div>
      <div id="selected-place-photos">${photosBody}</div>
      <div id="selected-place-reviews">${reviewsBody}</div>
    </section>
  `;
}

async function loadPlaceReviews(placeId) {
  if (!placeId || state.placeReviews[placeId]) return;
  try {
    const data = await api(`/api/places/${placeId}/reviews`);
    state.placeReviews[placeId] = data;
    const idx = state.places.findIndex((p) => p.id === placeId);
    if (idx >= 0 && data.place) {
      state.places[idx] = { ...state.places[idx], ...data.place };
    }
    if (state.tab === 'places' && state.selectedPlaceId === placeId) {
      const pricesEl = document.getElementById('selected-place-prices');
      const photosEl = document.getElementById('selected-place-photos');
      const reviewsEl = document.getElementById('selected-place-reviews');
      const badgeEl = document.getElementById('selected-place-rating-badge');
      const rateWrapEl = document.getElementById('selected-place-rate-wrap');
      if (pricesEl) {
        pricesEl.innerHTML = renderPriceTrackerHtml(data.place, data);
      }
      if (photosEl) {
        photosEl.innerHTML = renderSelectedPlacePhotosHtml(data.place, data);
      }
      if (reviewsEl) {
        reviewsEl.innerHTML = data.reviews?.length
          ? `<div class="review-list">${data.reviews.map((r) => renderReviewItem(r, true)).join('')}</div>`
          : `<div style="font-size:13px;color:var(--muted);">No crew reviews yet for this spot.</div>`;
      }
      if (badgeEl && data.place) {
        const cnt = data.place.rating_count ?? data.reviews?.length ?? 0;
        badgeEl.innerHTML =
          data.place.avg_rating != null
            ? `<span class="badge badge-star tabular">★ ${Number(data.place.avg_rating).toFixed(1)} · ${cnt} ${cnt === 1 ? 'review' : 'reviews'}</span>`
            : `<span class="badge badge-muted">No reviews yet</span>`;
      }
      if (rateWrapEl) {
        const visits = data.visits || [];
        const targetVisit = visits.find((v) => v.my_score != null) || visits[0] || null;
        const rateBtn = targetVisit
          ? `<button id="selected-place-rate-btn" class="btn btn-sm btn-outline" data-action="open-review-modal" data-dinner-id="${targetVisit.id}">${targetVisit.my_score != null ? 'Edit review' : '+ Write review'}</button>`
          : '';
        const photoBtn = canUploadPhotoForPlace(data.place, data)
          ? `<button class="btn btn-sm btn-outline" data-action="open-place-photo-upload" data-place-id="${data.place.id}">📷 Add photo</button>`
          : '';
        rateWrapEl.innerHTML = `${rateBtn}${photoBtn}`;
      }
    }
  } catch {
    if (state.tab === 'places' && state.selectedPlaceId === placeId) {
      const reviewsEl = document.getElementById('selected-place-reviews');
      if (reviewsEl) reviewsEl.innerHTML = '<div style="font-size:13px;color:var(--muted);">Could not load reviews.</div>';
    }
  }
}

function renderPlacesView() {
  const all = state.places || [];
  const visitedPlaces = all.filter((p) => (p.visit_count || 0) > 0);
  const untriedOpenPlaces = all.filter((p) => (p.visit_count || 0) === 0 && !p.is_closed);
  const closedPlaces = all.filter((p) => Boolean(p.is_closed));
  const todayIso = getTodayCentralIso();
  const totalVisits = visitedPlaces.reduce((sum, p) => sum + (p.visit_count || 0), 0);
  const tenPlus = [...visitedPlaces].filter((p) => (p.visit_count || 0) >= 10).sort((a, b) => b.visit_count - a.visit_count);
  const regulars = visitedPlaces.filter((p) => (p.visit_count || 0) >= 5);
  const oneHits = visitedPlaces.filter((p) => (p.visit_count || 0) === 1);
  const reviewedPlaces = visitedPlaces.filter((p) => (p.rating_count || 0) > 0 || p.avg_rating != null);
  const placesWithPhotos = visitedPlaces.filter((p) => (p.photo_count || 0) > 0);
  const byVisits = [...visitedPlaces].sort((a, b) => (b.visit_count - a.visit_count) || a.name.localeCompare(b.name));
  const byRecent = [...visitedPlaces]
    .filter((p) => effectiveLastVisited(p, todayIso))
    .sort((a, b) => {
      const aDate = effectiveLastVisited(a, todayIso) || '';
      const bDate = effectiveLastVisited(b, todayIso) || '';
      return bDate.localeCompare(aDate) || (b.visit_count - a.visit_count) || a.name.localeCompare(b.name);
    });
  const comebackPool = [...visitedPlaces]
    .filter((p) => !p.is_closed && (p.visit_count || 0) >= 5 && effectiveLastVisited(p, todayIso))
    .sort((a, b) => {
      const aDate = effectiveLastVisited(a, todayIso) || '';
      const bDate = effectiveLastVisited(b, todayIso) || '';
      return aDate.localeCompare(bDate);
    });
  const topDerby = [...visitedPlaces]
    .filter((p) => (p.city || '').toLowerCase().includes('derby') || (p.address || '').toLowerCase().includes('derby'))
    .sort((a, b) => b.visit_count - a.visit_count)[0];

  const trophies = [
    byVisits[0] && {
      icon: '🏆',
      title: 'All-Time Crown',
      place: byVisits[0],
      meta: `${byVisits[0].visit_count} visits · #1 spot`,
    },
    byVisits[1] && {
      icon: '🥈',
      title: 'Silver Regular',
      place: byVisits[1],
      meta: `${byVisits[1].visit_count} visits · #2 spot`,
    },
    byVisits[2] && {
      icon: '🥉',
      title: 'Bronze Classic',
      place: byVisits[2],
      meta: `${byVisits[2].visit_count} visits · #3 spot`,
    },
    comebackPool[0] && {
      icon: '🕰️',
      title: 'Dusty Boot (Comeback Due)',
      place: comebackPool[0],
      meta: `${comebackPool[0].visit_count}× regular · Last ${fmtShortDate(effectiveLastVisited(comebackPool[0], todayIso))}`,
    },
    byRecent[0] && {
      icon: '🔥',
      title: 'Most Recent Stop',
      place: byRecent[0],
      meta: `${fmtDate(effectiveLastVisited(byRecent[0], todayIso))} · ${byRecent[0].visit_count}× total`,
    },
    topDerby && {
      icon: '⭐',
      title: 'Derby Champion',
      place: topDerby,
      meta: `${topDerby.visit_count} visits in Derby`,
    },
    (() => {
      const byLatestEb = [...all]
        .filter((p) => !p.is_closed && hasEbReview(p) && p.eb_review_date)
        .sort((a, b) => (b.eb_review_date || '').localeCompare(a.eb_review_date || '') || (b.id - a.id));
      const latestEb =
        byLatestEb[0] ||
        (state.bootstrap?.latestEbReviewed && !state.bootstrap.latestEbReviewed.is_closed && hasEbReview(state.bootstrap.latestEbReviewed)
          ? state.bootstrap.latestEbReviewed
          : null);
      if (!latestEb) return null;
      return {
        icon: '📰',
        title: 'Latest E.B. Review',
        place: latestEb,
        meta: `${fmtDate(latestEb.eb_review_date)} · ${Number(latestEb.visit_count || 0) === 0 ? 'Untried spot' : `${latestEb.visit_count}× visited`}`,
      };
    })(),
  ].filter(Boolean);

  const trophyHtml = trophies.length
    ? `
      <section class="trophy-section">
        <div class="card-kicker" style="margin-bottom:10px;">
          <span>Club Trophies &amp; Hall of Fame</span>
          <span>Click any trophy to focus on map</span>
        </div>
        <div class="trophy-grid">
          ${trophies
            .map(
              (t) => `
            <button class="trophy-card" data-action="focus-trophy" data-place-id="${t.place.id}" data-place-untried="${Number(t.place.visit_count || 0) === 0 ? '1' : '0'}">
              <span class="trophy-icon">${t.icon}</span>
              <span style="min-width:0;">
                <span class="trophy-kicker">${esc(t.title)}</span>
                <span class="trophy-winner" style="display:block;">${esc(t.place.name)}</span>
                <span class="trophy-meta" style="display:block;">${esc(t.meta)}</span>
              </span>
            </button>
          `,
            )
            .join('')}
        </div>
        ${
          tenPlus.length
            ? `<div class="hof-chips">
                 <span style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:var(--muted);">10+ Visits Club (${tenPlus.length}):</span>
                 ${tenPlus
                   .map(
                     (p) =>
                       `<button class="filter-pill" data-action="focus-trophy" data-place-id="${p.id}">${esc(p.name)} <strong>${p.visit_count}×</strong></button>`,
                   )
                   .join('')}
               </div>`
            : ''
        }
      </section>
    `
    : '';

  const list = getFilteredPlaces();
  const totalPages = Math.max(1, Math.ceil(list.length / PLACES_PAGE_SIZE));

  if (state.syncPageToSelectedPlace && all.length > 0) {
    if (state.selectedPlaceId) {
      const idx = list.findIndex((p) => p.id === state.selectedPlaceId);
      if (idx >= 0) {
        state.placesPage = Math.floor(idx / PLACES_PAGE_SIZE) + 1;
      }
    }
    state.syncPageToSelectedPlace = false;
  }

  state.placesPage = Math.min(Math.max(1, state.placesPage), totalPages);
  const startIdx = (state.placesPage - 1) * PLACES_PAGE_SIZE;
  const endIdx = Math.min(startIdx + PLACES_PAGE_SIZE, list.length);
  const pagedList = list.slice(startIdx, endIdx);

  const selected = list.find((p) => p.id === state.selectedPlaceId) || pagedList[0] || null;
  if (selected && !list.some((p) => p.id === state.selectedPlaceId)) {
    state.selectedPlaceId = selected.id;
  }

  const pricedPlaces = visitedPlaces.filter((p) => p.avg_meal_price != null);

  const filterDefs = [
    { id: 'all', label: `Visited (${visitedPlaces.length})` },
    { id: 'untried', label: `🆕 Untried / New (${untriedOpenPlaces.length})` },
    { id: 'closed', label: `🚫 Closed (${closedPlaces.length})` },
    { id: 'photos', label: `📷 Photos (${placesWithPhotos.length})` },
    { id: 'reviewed', label: `⭐ Reviewed (${reviewedPlaces.length})` },
    { id: 'priced', label: `💵 Prices (${pricedPlaces.length})` },
    { id: 'ten_plus', label: `🏆 10+ Club (${tenPlus.length})` },
    { id: 'regulars', label: `🔥 Regulars 5+ (${regulars.length})` },
    { id: 'comeback', label: '🕰️ Comeback Due' },
    { id: 'one_hit', label: `⚡ One-Hit (${oneHits.length})` },
  ];

  const filterHtml = filterDefs
    .map(
      (f) =>
        `<button class="filter-pill ${state.placesFilter === f.id ? 'active' : ''}" data-action="filter-places" data-filter="${f.id}">${f.label}</button>`,
    )
    .join('');

  const listHtml = pagedList
    .map((p) => {
      const lv = effectiveLastVisited(p, todayIso);
      const rowClasses = `place-card-row ${selected?.id === p.id ? 'selected' : ''} ${p.is_closed ? 'is-closed' : ''}`.trim();
      const statusBadge = p.is_closed
        ? '<span class="badge badge-closed">Closed</span>'
        : isNewDiscovery(p)
          ? '<span class="badge badge-new">New</span>'
          : (p.visit_count || 0) === 0
            ? '<span class="badge badge-untried">Untried</span>'
            : '';
      const subParts = [
        p.cuisine ? esc(p.cuisine) : '',
        esc(p.address || p.city),
        lv ? `Last ${fmtShortDate(lv)}` : p.discovered_at && !p.visit_count ? `Added ${fmtShortDate(p.discovered_at)}` : '',
      ].filter(Boolean);
      return `
      <button class="${rowClasses}" data-action="select-place" data-place-id="${p.id}">
        <div class="place-card-info">
          <div class="place-name">${esc(p.name)}${!p.is_closed && p.visit_count >= 10 ? ' 🏆' : !p.is_closed && p.visit_count >= 5 ? ' 🔥' : ''}</div>
          <div class="place-addr">${subParts.join(' · ')}</div>
        </div>
        <div class="place-card-badges">
          ${statusBadge}
          ${(p.photo_count || 0) > 0 ? `<span class="badge badge-photo tabular">📷 ${p.photo_count}</span>` : ''}
          ${p.avg_meal_price != null ? `<span class="badge badge-price tabular" title="Average meal price">💵 ${fmtPrice(p.avg_meal_price)}</span>` : ''}
          ${p.avg_rating != null ? `<span class="badge badge-star tabular">★ ${Number(p.avg_rating).toFixed(1)}</span>` : ''}
          <span class="badge badge-muted tabular">${p.visit_count}×</span>
        </div>
      </button>
    `;
    })
    .join('');

  const scopeCount = state.placesFilter === 'untried' ? untriedOpenPlaces.length : state.placesFilter === 'closed' ? closedPlaces.length : visitedPlaces.length;
  const rangeLabel = list.length
    ? `Showing ${startIdx + 1}–${endIdx} of ${list.length}${list.length !== scopeCount && state.placesFilter !== 'all' ? ` (of ${scopeCount})` : ''}`
    : 'No matching places';
  const paginationHtml = renderPlacesPagination(state.placesPage, totalPages);

  return `
    <div style="display:flex;align-items:baseline;justify-content:space-between;flex-wrap:wrap;gap:12px;margin-bottom:14px;">
      <div>
        <h1 class="hero-title" style="margin-bottom:2px;">Places</h1>
        <p class="hero-sub" style="margin:0;">${visitedPlaces.length} visited spots · ${untriedOpenPlaces.length} untried Wichita By E.B. spots ready for polls</p>
      </div>
      <button class="btn btn-sm btn-primary" data-action="open-new-place">+ Add new place</button>
    </div>
    <div class="places-stats-bar">
      <div class="places-stat-tile">
        <div class="places-stat-val">${visitedPlaces.length}</div>
        <div class="places-stat-lbl">Visited restaurants</div>
      </div>
      <div class="places-stat-tile">
        <div class="places-stat-val">${totalVisits}</div>
        <div class="places-stat-lbl">Logged venue visits</div>
      </div>
      <div class="places-stat-tile">
        <div class="places-stat-val">${state.bootstrap?.stats?.avg_meal_price != null ? fmtPrice(state.bootstrap.stats.avg_meal_price) : tenPlus.length}</div>
        <div class="places-stat-lbl">${state.bootstrap?.stats?.avg_meal_price != null ? 'Avg meal price' : '10+ Visits Hall of Fame'}</div>
      </div>
      <div class="places-stat-tile">
        <div class="places-stat-val">${oneHits.length}</div>
        <div class="places-stat-lbl">One-hit wonders (1×)</div>
      </div>
    </div>
    ${trophyHtml}
    <div class="toolbar">
      <input id="places-search" class="input" style="min-width:220px;flex:1;" placeholder="Filter restaurants…" value="${esc(state.placesQuery)}" />
      <select id="places-sort" class="select">
        <option value="visits" ${state.placesSort === 'visits' ? 'selected' : ''}>Most visited</option>
        <option value="rating" ${state.placesSort === 'rating' ? 'selected' : ''}>Top rated</option>
        <option value="price" ${state.placesSort === 'price' ? 'selected' : ''}>Meal price</option>
        <option value="recent" ${state.placesSort === 'recent' ? 'selected' : ''}>Most recent</option>
        <option value="eb_recent" ${state.placesSort === 'eb_recent' ? 'selected' : ''}>Recently reviewed (E.B.)</option>
        <option value="alpha" ${state.placesSort === 'alpha' ? 'selected' : ''}>A – Z</option>
      </select>
    </div>
    <div class="filter-pills" style="margin-bottom:12px;">${filterHtml}</div>
    <div class="places-layout">
      <div class="places-list-col">
        <div id="places-list-top" class="places-list-meta">
          <span>${rangeLabel}</span>
          ${totalPages > 1 ? `<span>Page ${state.placesPage} of ${totalPages}</span>` : ''}
        </div>
        <div class="places-list-wrap">${listHtml || '<div class="card muted-bg">No matching places.</div>'}</div>
        ${paginationHtml}
      </div>
      <div class="places-right-col">
        ${renderSelectedPlaceCard(selected)}
        <div id="places-map" class="places-map-wrap"></div>
      </div>
    </div>
  `;
}

async function loadBeers() {
  state.beersLoading = true;
  if (state.tab === 'beers') render();
  try {
    const qs = new URLSearchParams();
    if (state.beersQuery) qs.set('q', state.beersQuery);
    if (state.beersUser) qs.set('user', state.beersUser);
    if (state.beersSort) qs.set('sort', state.beersSort);
    const res = await api(`/api/beers?${qs.toString()}`);
    state.beers = res.beers || [];
    state.beerStats = res.stats || state.beerStats;
  } catch (err) {
    toast(err.message || 'Could not load beers');
  } finally {
    state.beersLoading = false;
    if (state.tab === 'beers') render();
  }
}

function renderBeerView() {
  const beers = state.beers || [];
  const stats = state.beerStats || { total: 0, avg_rating: null, breweries: 0, styles: 0 };
  const crew = state.bootstrap?.users || [];
  const me = state.bootstrap?.user;
  const crewOptions = crew
    .map((u) => `<option value="${esc(u.slug)}" ${state.beersUser === u.slug ? 'selected' : ''}>${esc(u.name)}</option>`)
    .join('');

  const cards = beers
    .map((b) => {
      const who = b.user_name || b.user_slug;
      const loggedDate = String(b.created_at || '').slice(0, 10);
      return `
        <article class="beer-card">
          ${
            b.image_url
              ? `<button type="button" class="beer-photo-btn" data-action="view-beer-photo" data-beer-id="${b.id}" aria-label="View photo of ${esc(b.name)}"><img src="${esc(b.image_url)}" alt="${esc(b.name)}" loading="lazy" /></button>`
              : `<div class="beer-photo-fallback" aria-hidden="true">🍺</div>`
          }
          <div class="beer-card-body">
            <div class="beer-card-head">
              <div style="min-width:0;">
                <div class="beer-card-name">${esc(b.name)}</div>
                <div class="beer-card-brewery">${esc(b.brewery || 'Brewery not set')}${b.style ? ` · ${esc(b.style)}` : ''}</div>
              </div>
              ${b.rating != null ? `<span class="badge badge-star tabular" title="${b.rating} out of 5">★ ${Number(b.rating).toFixed(1)}</span>` : ''}
            </div>
            ${b.purchased_where ? `<div class="beer-card-where">📍 ${esc(b.purchased_where)}</div>` : ''}
            ${b.notes ? `<div class="beer-card-notes">${esc(b.notes)}</div>` : ''}
            <div class="beer-card-foot">
              <span class="beer-card-by">${avatarHtml(b.user_slug, who, 'sm')}<span>${esc(who)}</span>${loggedDate ? `<span class="beer-card-date">· ${fmtShortDate(loggedDate)}</span>` : ''}</span>
              ${b.user_slug === me?.slug ? `<button type="button" class="link-btn" data-action="delete-beer" data-beer-id="${b.id}">Delete</button>` : ''}
            </div>
          </div>
        </article>
      `;
    })
    .join('');

  const emptyHtml = state.beersLoading
    ? '<div class="card muted-bg">Loading the beer cellar…</div>'
    : state.beersQuery || state.beersUser
      ? '<div class="card muted-bg">No beers match that search. Try a brewery, store, or crew member.</div>'
      : `<div class="card muted-bg" style="text-align:center;padding:28px 18px;">
           <div style="font-size:32px;margin-bottom:6px;" aria-hidden="true">🍺</div>
           <div style="font-weight:750;margin-bottom:4px;">The cellar is empty</div>
           <div class="hero-sub" style="margin:0 0 12px;">Log the first beer — name, where you bought it, a rating, and a photo.</div>
           <button class="btn btn-primary btn-sm" data-action="open-beer-modal">+ Log a beer</button>
         </div>`;

  return `
    <div style="display:flex;align-items:baseline;justify-content:space-between;flex-wrap:wrap;gap:12px;margin-bottom:14px;">
      <div>
        <h1 class="hero-title" style="margin-bottom:2px;">Beer cellar</h1>
        <p class="hero-sub" style="margin:0;">Everything the crew has bought, rated, and photographed — searchable across everyone.</p>
      </div>
      <button class="btn btn-sm btn-primary" data-action="open-beer-modal">+ Log a beer</button>
    </div>
    <div class="places-stats-bar">
      <div class="places-stat-tile">
        <div class="places-stat-val">${Number(stats.total) || 0}</div>
        <div class="places-stat-lbl">Beers logged</div>
      </div>
      <div class="places-stat-tile">
        <div class="places-stat-val">${stats.avg_rating != null ? `★ ${Number(stats.avg_rating).toFixed(1)}` : '—'}</div>
        <div class="places-stat-lbl">Crew average</div>
      </div>
      <div class="places-stat-tile">
        <div class="places-stat-val">${Number(stats.breweries) || 0}</div>
        <div class="places-stat-lbl">Breweries</div>
      </div>
      <div class="places-stat-tile">
        <div class="places-stat-val">${Number(stats.styles) || 0}</div>
        <div class="places-stat-lbl">Styles</div>
      </div>
    </div>
    <div class="toolbar">
      <input id="beer-search" class="input" style="min-width:220px;flex:1;" placeholder="Search beers, breweries, stores, crew…" value="${esc(state.beersQuery)}" />
      <select id="beer-crew-filter" class="select" aria-label="Filter by crew member">
        <option value="">All crew</option>
        ${crewOptions}
      </select>
      <select id="beer-sort" class="select" aria-label="Sort beers">
        <option value="recent" ${state.beersSort === 'recent' ? 'selected' : ''}>Newest first</option>
        <option value="rating" ${state.beersSort === 'rating' ? 'selected' : ''}>Top rated</option>
        <option value="name" ${state.beersSort === 'name' ? 'selected' : ''}>A – Z</option>
      </select>
    </div>
    ${beers.length ? `<div class="beer-grid">${cards}</div>` : emptyHtml}
    ${beers.length ? `<div class="places-list-meta" style="margin-top:10px;"><span>Showing ${beers.length} beer${beers.length === 1 ? '' : 's'}${state.beersQuery || state.beersUser ? ' matching your filters' : ''}</span></div>` : ''}
  `;
}

function renderBeerPhotoPreview(prepared) {
  const el = document.getElementById('beer-photo-preview');
  if (!el) return;
  if (!prepared) {
    el.innerHTML = '<span style="font-size:12px;color:var(--muted);">📷 Add a photo — tap to choose or paste a screenshot</span>';
    return;
  }
  el.innerHTML = `
    <span style="display:flex;align-items:center;gap:10px;width:100%;">
      <img src="${esc(prepared.dataUrl)}" alt="Beer photo preview" style="width:56px;height:56px;object-fit:cover;border-radius:8px;" />
      <span style="font-size:12px;color:var(--muted);flex:1;">Photo ready · ${Math.max(1, Math.round((prepared.byteSize || 0) / 1024))} KB</span>
      <button type="button" class="link-btn" data-action="remove-beer-photo">Remove</button>
    </span>
  `;
}

function openBeerModal() {
  state.beerRating = 5;
  state.pendingBeerPhoto = null;
  openModal(`
    <h2 class="hero-title" style="font-size:20px;margin-bottom:6px;">Log a beer</h2>
    <p class="hero-sub" style="margin-bottom:14px;">Track what you bought, where, how it scored, and what it looked like.</p>
    <div class="stack" style="gap:10px;">
      <input id="beer-name" class="input" maxlength="120" placeholder="Beer name (e.g. Tank 7)" />
      <div style="display:flex;gap:8px;">
        <input id="beer-brewery" class="input" style="flex:1;min-width:0;" maxlength="120" placeholder="Brewery" />
        <input id="beer-style" class="input" style="flex:1;min-width:0;" maxlength="120" placeholder="Style (IPA, stout…)" />
      </div>
      <input id="beer-where" class="input" maxlength="120" placeholder="Where you bought it (store, bar, brewery)" />
      <div>
        <div class="beer-form-label">Your rating</div>
        <div id="beer-star-row" class="star-row">
          ${[1, 2, 3, 4, 5]
            .map(
              (n) =>
                `<button type="button" class="star-btn ${state.beerRating >= n ? 'on' : ''}" data-action="set-beer-star" data-score="${n}" aria-label="${n} star${n === 1 ? '' : 's'}">★</button>`,
            )
            .join('')}
        </div>
      </div>
      <textarea id="beer-notes" class="textarea" maxlength="600" placeholder="Tasting notes — what it tasted like, would you buy it again? (optional)"></textarea>
      <div>
        <input id="beer-photo-input" class="sr-only-file" type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/*" />
        <label for="beer-photo-input" id="beer-photo-preview" class="meal-photo-dropzone" style="padding:10px 12px;"></label>
      </div>
      <div id="beer-feedback"></div>
      <div class="btn-row" style="justify-content:flex-end;">
        <button class="btn btn-secondary btn-sm" data-action="close-modal">Cancel</button>
        <button id="beer-submit-btn" class="btn btn-primary btn-sm" data-action="submit-beer">Save beer</button>
      </div>
    </div>
  `);
  renderBeerPhotoPreview(null);
}

function openBeerPhotoModal(beerId) {
  const beer = (state.beers || []).find((b) => Number(b.id) === Number(beerId));
  if (!beer || !beer.image_url) return;
  openModal(`
    <div class="meal-lightbox">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
        <div style="min-width:0;">
          <div style="font-weight:750;font-size:16px;">${esc(beer.name)}</div>
          <div style="font-size:12px;color:var(--muted);">${esc(beer.brewery || '')}${beer.style ? ` · ${esc(beer.style)}` : ''} · ${esc(beer.user_name || beer.user_slug)}</div>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" data-action="close-modal">Close</button>
      </div>
      <div class="meal-lightbox-img-wrap">
        <img class="meal-lightbox-img" src="${esc(beer.image_url)}" alt="${esc(beer.name)}" />
      </div>
    </div>
  `);
}

function renderCrewSubnav(active) {
  return `
    <div class="crew-subnav" role="tablist" aria-label="Crew sections">
      <button type="button" class="crew-subtab ${active === 'rotation' ? 'active' : ''}" data-action="goto-tab" data-target="rotation" role="tab" aria-selected="${active === 'rotation' ? 'true' : 'false'}">🔄 Rotation &amp; Schedule</button>
      <button type="button" class="crew-subtab ${active === 'crew' ? 'active' : ''}" data-action="goto-tab" data-target="crew" role="tab" aria-selected="${active === 'crew' ? 'true' : 'false'}">👥 Crew &amp; Stats</button>
    </div>
  `;
}

function renderRotationView() {
  syncRotationDraftFromBootstrap(false);
  const b = state.bootstrap;
  const users = b?.users || [];
  const userMap = new Map(users.map((u) => [u.slug, u]));
  const activeDinner = b?.thisWeek?.dinner || null;
  const realDinners = [activeDinner, ...(b?.upcoming || [])].filter(Boolean);
  const savedRot = users.filter((u) => u.is_rotation);

  const projectedRows = [];
  if (savedRot.length > 0 && realDinners.length < Math.min(8, Math.max(5, savedRot.length))) {
    const recentSlugsDesc = realDinners
      .filter((d) => d.status !== 'cancelled')
      .map((d) => d.host_slug)
      .reverse();
    let lastDate = realDinners.length ? realDinners[realDinners.length - 1].dinner_date : getTodayCentralIso();
    const targetDisplayCount = Math.min(8, Math.max(5, savedRot.length));
    while (realDinners.length + projectedRows.length < targetDisplayCount) {
      lastDate = shiftIsoDate(dateForWeekdayInIsoWeek(lastDate, 'Tuesday'), 7);
      const win = new Set(recentSlugsDesc.slice(0, Math.max(0, savedRot.length - 1)).filter(Boolean));
      const lastIdx = savedRot.findIndex((u) => u.slug === recentSlugsDesc[0]);
      let nextU = savedRot[(lastIdx >= 0 ? lastIdx + 1 : 0) % savedRot.length];
      for (let step = 1; step <= savedRot.length; step++) {
        const cand = savedRot[(lastIdx >= 0 ? lastIdx + step : step - 1) % savedRot.length];
        if (!win.has(cand.slug)) {
          nextU = cand;
          break;
        }
      }
      recentSlugsDesc.unshift(nextU.slug);
      projectedRows.push({
        projected: true,
        dinner_date: lastDate,
        day_of_week: 'Tuesday',
        start_time: '18:30',
        host_slug: nextU.slug,
        host_label: nextU.name,
      });
    }
  }

  const scheduleRowsHtml = [...realDinners, ...projectedRows]
    .map((row, idx) => {
      if (row.projected) {
        return `
          <div class="rot-schedule-row is-projected">
            <div class="rot-schedule-main">
              ${avatarHtml(row.host_slug, row.host_label)}
              <div style="min-width:0;">
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                  <span style="font-weight:650;font-size:14px;">${esc(row.host_label)}</span>
                  <span class="badge badge-muted">Projected</span>
                </div>
                <div style="font-size:12px;color:var(--muted);">${esc(row.day_of_week)} · ${fmtShortDate(row.dinner_date)} · ${fmtTime(row.start_time)}</div>
              </div>
            </div>
            <div class="rot-schedule-actions">
              <span class="badge badge-muted">Auto-queued</span>
            </div>
          </div>
        `;
      }

      const isCurrent = activeDinner && Number(row.id) === Number(activeDinner.id);
      const weekLabel = isCurrent ? 'This week' : idx === 1 ? 'Next week' : `In ${idx} wks`;
      const weekBadgeClass = isCurrent ? 'badge-red' : 'badge-muted';
      const placeName = isCurrent ? b?.thisWeek?.place?.name : row.restaurant_name;
      const pollIds = parsePollIds(row.noon_draw_ids);

      let statusBadge = '<span class="badge badge-muted">Open</span>';
      let actionBtn = `<button type="button" class="btn btn-sm btn-outline" data-action="open-pass-swap" data-dinner-id="${row.id}">Change host</button>`;

      if (row.status === 'cancelled') {
        statusBadge = `<span class="badge badge-red"${row.cancel_reason ? ` title="${esc(row.cancel_reason)}"` : ''}>✕ Cancelled</span>`;
        actionBtn = `<button type="button" class="btn btn-sm btn-outline" data-action="restore-night" data-dinner-id="${row.id}">Restore</button>`;
      } else if (placeName) {
        statusBadge = `<span class="badge badge-ok">📍 ${esc(placeName)}</span>`;
      } else if (pollIds.length >= 2) {
        statusBadge = `<span class="badge badge-muted">🗳 Poll</span>`;
      }

      return `
        <div class="rot-schedule-row">
          <div class="rot-schedule-main">
            ${avatarHtml(row.host_slug, row.host_label)}
            <div style="min-width:0;">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <span style="font-weight:650;font-size:14px;">${esc(row.host_label)}</span>
                <span class="badge ${weekBadgeClass}">${weekLabel}</span>
              </div>
              <div style="font-size:12px;color:var(--muted);">${esc(row.day_of_week)} · ${fmtShortDate(row.dinner_date)} · ${fmtTime(row.start_time)}</div>
            </div>
          </div>
          <div class="rot-schedule-actions">
            ${statusBadge}
            ${actionBtn}
          </div>
        </div>
      `;
    })
    .join('');

  const draftOrder = Array.isArray(state.rotationDraftOrder) ? state.rotationDraftOrder : getRotationSlugsFromBootstrap();
  const draftSet = new Set(draftOrder);

  const editorRowsHtml = draftOrder
    .map((slug, idx) => {
      const u = userMap.get(slug);
      if (!u) return '';
      const isCurrentHost = activeDinner?.host_slug === u.slug;
      return `
        <div class="rot-order-row">
          <div class="rot-order-member">
            <span class="tabular" style="width:18px;font-weight:700;color:var(--muted);">${idx + 1}</span>
            ${avatarHtml(u.slug, u.name)}
            <span style="font-weight:650;">${esc(u.name)}</span>
            ${isCurrentHost ? '<span class="badge badge-red">This week</span>' : ''}
          </div>
          <div class="rot-order-controls">
            <button type="button" class="rot-order-btn" data-action="rot-move-up" data-slug="${esc(u.slug)}" title="Move up" aria-label="Move ${esc(u.name)} up" ${idx === 0 || state.rotationSaving ? 'disabled' : ''}>↑</button>
            <button type="button" class="rot-order-btn" data-action="rot-move-down" data-slug="${esc(u.slug)}" title="Move down" aria-label="Move ${esc(u.name)} down" ${idx === draftOrder.length - 1 || state.rotationSaving ? 'disabled' : ''}>↓</button>
            <button type="button" class="btn btn-sm btn-secondary" data-action="rot-toggle-member" data-slug="${esc(u.slug)}" ${draftOrder.length <= 1 || state.rotationSaving ? 'disabled' : ''}>Remove</button>
          </div>
        </div>
      `;
    })
    .join('');

  const benchUsers = users.filter((u) => u.is_active !== 0 && !draftSet.has(u.slug));
  const benchHtml = benchUsers.length
    ? `
      <div class="rot-bench-section">
        <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:var(--muted);margin-bottom:6px;">Not in rotation</div>
        <div class="list-clean">
          ${benchUsers
            .map(
              (u) => `
            <div class="rot-order-row">
              <div class="rot-order-member">
                ${avatarHtml(u.slug, u.name)}
                <span style="font-weight:600;">${esc(u.name)}</span>
              </div>
              <button type="button" class="btn btn-sm btn-outline" data-action="rot-toggle-member" data-slug="${esc(u.slug)}" ${state.rotationSaving ? 'disabled' : ''}>+ Add</button>
            </div>
          `,
            )
            .join('')}
        </div>
      </div>
    `
    : '';

  const overrides = b?.recentRotationOverrides || [];
  const overridesHtml = overrides.length
    ? `
      <section class="card">
        <div class="card-kicker">
          <span>Recent rotation changes</span>
          <span>Last ${overrides.length}</span>
        </div>
        <div class="list-clean">
          ${overrides
            .map((item) => {
              const fromLabel = item.from_name || item.from_slug;
              const toLabel = item.to_name || item.to_slug;
              const actorLabel = item.actor_name || item.actor_slug;
              const verb =
                item.action === 'swap'
                  ? `swapped with ${toLabel}`
                  : item.action === 'assign'
                    ? `reassigned to ${toLabel}`
                    : `passed to ${toLabel}`;
              return `
                <div class="rot-audit-item">
                  <div style="min-width:0;">
                    <div><strong>${esc(fromLabel)}</strong> ${esc(verb)}</div>
                    <div style="font-size:11.5px;color:var(--muted);">by ${esc(actorLabel)}</div>
                  </div>
                  ${item.dinner_date ? `<span class="badge badge-muted">${fmtShortDate(item.dinner_date)}</span>` : ''}
                </div>
              `;
            })
            .join('')}
        </div>
      </section>
    `
    : '';

  return `
    ${renderCrewSubnav('rotation')}
    <div class="crew-grid">
      <div class="stack">
        <section class="card">
          <div class="card-kicker">
            <span>Upcoming host schedule</span>
            <span>${realDinners.length} scheduled</span>
          </div>
          <div class="list-clean">${scheduleRowsHtml || '<div style="font-size:13px;color:var(--muted);padding:8px 0;">No upcoming weeks scheduled.</div>'}</div>
          <div style="font-size:12px;color:var(--muted);margin-top:10px;">
            Cancelling a night moves all upcoming turns forward 1 week so nobody loses their pick.
          </div>
        </section>
        ${overridesHtml}
      </div>
      <div class="stack">
        <section class="card">
          <div class="card-kicker">
            <span>Base rotation order</span>
            <span>${draftOrder.length} ${draftOrder.length === 1 ? 'host' : 'hosts'}</span>
          </div>
          <p class="hero-sub" style="margin-bottom:10px;font-size:13px;">
            Reorder who picks next or add/remove crew members from the weekly queue.
          </p>
          <div class="list-clean">${editorRowsHtml}</div>
          ${benchHtml}
          <label class="rot-apply-check">
            <input id="rot-apply-upcoming" type="checkbox" ${state.rotationApplyUpcoming ? 'checked' : ''} ${state.rotationSaving ? 'disabled' : ''} />
            <span>Apply new order to upcoming open weeks (keeps already-picked places intact)</span>
          </label>
          <div class="rot-save-bar">
            ${state.rotationDraftDirty ? `<button type="button" class="btn btn-secondary btn-sm" data-action="reset-rotation-draft" ${state.rotationSaving ? 'disabled' : ''}>Reset</button>` : ''}
            <button type="button" class="btn btn-primary btn-sm" data-action="save-rotation-order" ${!state.rotationDraftDirty || state.rotationSaving ? 'disabled' : ''}>
              ${state.rotationSaving ? 'Saving…' : state.rotationDraftDirty ? 'Save rotation' : 'Saved'}
            </button>
          </div>
        </section>
      </div>
    </div>
  `;
}

function renderCrewView() {
  const b = state.bootstrap;
  const hostStats = b.hostStats || [];
  const maxHost = Math.max(...hostStats.map((h) => h.hosted_count), 1);
  const topHostCount = Math.max(...hostStats.map((h) => h.hosted_count), 0);
  const kingsOfHosting = topHostCount > 0 ? hostStats.filter((h) => h.hosted_count === topHostCount) : [];
  const kingSlugs = new Set(kingsOfHosting.map((h) => h.host_slug));
  const runnerUpHost = hostStats.find((h) => !kingSlugs.has(h.host_slug));

  const selloutStats = b.selloutStats || [];
  const maxSellouts = Math.max(...selloutStats.map((s) => s.sellout_count), 0);
  const shameHolders = maxSellouts > 0 ? selloutStats.filter((s) => s.sellout_count === maxSellouts) : [];
  const shameSlugs = new Set(shameHolders.map((s) => s.user_slug));
  const recentSellouts = b.recentSellouts || [];

  const kingLeadTxt =
    kingsOfHosting.length === 1 && runnerUpHost
      ? `+${topHostCount - runnerUpHost.hosted_count} ahead of ${runnerUpHost.host_label}`
      : kingsOfHosting.length > 1
        ? `Tied at ${topHostCount} dinners hosted`
        : 'All-time hosting leader';
  const kingLastTxt = kingsOfHosting[0]?.last_hosted ? `Last hosted ${fmtDate(kingsOfHosting[0].last_hosted)}` : '';
  const kingCardBody = kingsOfHosting.length
    ? `
      <div class="crown-winner-row">
        <div style="display:flex;align-items:center;gap:6px;">
          ${kingsOfHosting.map((k) => avatarHtml(k.host_slug, k.host_label, 'lg')).join('')}
        </div>
        <div style="min-width:0;">
          <div class="crown-title">${esc(kingsOfHosting.map((k) => k.host_label).join(' & '))}</div>
          <div class="crown-meta">${esc(kingLeadTxt)}${kingLastTxt ? ` · ${esc(kingLastTxt)}` : ''}</div>
        </div>
      </div>
      <div class="btn-row">
        ${kingsOfHosting.length === 1 ? `<button class="btn btn-outline btn-sm" data-action="crew-view-host-history" data-host="${esc(kingsOfHosting[0].host_slug)}">View ${esc(kingsOfHosting[0].host_label)}’s dinners →</button>` : ''}
      </div>
    `
    : `<div class="crown-meta">No completed host records found.</div>`;

  const shameHolderTitle =
    shameHolders.length > 1
      ? `Co-Holders: ${shameHolders.map((s) => s.user_name).join(' & ')}`
      : shameHolders[0]?.user_name || '';
  const shameMetaParts = [];
  if (shameHolders[0]?.last_sellout_date) {
    shameMetaParts.push(`Last sellout ${fmtShortDate(shameHolders[0].last_sellout_date)}`);
  }
  if (shameHolders[0]?.last_sellout_note) {
    shameMetaParts.push(`“${shameHolders[0].last_sellout_note}”`);
  }
  const shameCardBody =
    maxSellouts > 0
      ? `
        <div class="crown-winner-row">
          <div style="display:flex;align-items:center;gap:6px;">
            ${shameHolders.map((s) => avatarHtml(s.user_slug, s.user_name, 'lg')).join('')}
          </div>
          <div style="min-width:0;">
            <div class="crown-title">${esc(shameHolderTitle)}</div>
            <div class="crown-meta">${esc(shameMetaParts.join(' · ') || 'Reigning sellout leader since Nov 2026')}</div>
          </div>
        </div>
        <div class="btn-row">
          <button class="btn btn-outline btn-sm" data-action="open-sellout-modal">Log / edit sellouts</button>
        </div>
      `
      : `
        <div class="crown-winner-row">
          <div class="crown-emblem" aria-hidden="true">👑</div>
          <div style="min-width:0;">
            <div class="crown-title">Crown Unclaimed</div>
            <div class="crown-meta">Tracked forward from Nov 2026 — skipping a week (“Can’t make it”) claims the Crown of Shame.</div>
          </div>
        </div>
        <div class="btn-row">
          <button class="btn btn-outline btn-sm" data-action="open-sellout-modal">Log a sellout</button>
        </div>
      `;

  const rotHtml = (b.users || [])
    .filter((u) => u.is_rotation)
    .map(
      (u, i) => `
      <div class="row-item">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <span class="tabular" style="width:18px;font-weight:700;color:var(--muted);">${i + 1}</span>
          ${avatarHtml(u.slug, u.name)}
          <span style="font-weight:650;">${esc(u.name)}</span>
          ${b.thisWeek?.dinner?.host_slug === u.slug ? '<span class="badge badge-red">This week</span>' : ''}
          ${kingSlugs.has(u.slug) ? '<span class="badge badge-gold">👑 King</span>' : ''}
          ${shameSlugs.has(u.slug) ? '<span class="badge badge-shame">👑 Shame</span>' : ''}
        </div>
        <span style="font-size:12px;color:var(--muted);">Active queue</span>
      </div>
    `,
    )
    .join('');

  const leaderHtml = hostStats
    .map((h) => {
      const pct = Math.round((h.hosted_count / maxHost) * 100);
      const isKing = kingSlugs.has(h.host_slug);
      const fav = h.favorite_place;
      const favHtml = fav
        ? `<div style="font-size:11px;color:var(--muted);margin-top:2px;display:flex;align-items:center;gap:4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
            <span>Fav spot:</span>
            <button class="link-btn" data-action="focus-place" data-place-id="${fav.restaurant_id}" style="font-size:11px;font-weight:600;padding:0;max-width:140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:left;">${esc(fav.restaurant_name)}</button>
            <span class="tabular">(${fav.times_picked}×)</span>
          </div>`
        : '';
      return `
        <div style="padding:7px 0;border-bottom:1px solid var(--line);">
          <div style="display:flex;align-items:center;gap:10px;">
            ${avatarHtml(h.host_slug, h.host_label, 'sm')}
            <div style="width:110px;display:flex;align-items:center;gap:5px;flex-shrink:0;">
              <span style="font-weight:${isKing ? '750' : '600'};font-size:13px;">${esc(h.host_label)}</span>
              ${isKing ? `<span class="badge badge-gold" style="padding:1px 6px;font-size:10px;">👑 ${kingsOfHosting.length > 1 ? 'Co-King' : 'King'}</span>` : ''}
            </div>
            <div class="stat-bar-track"><div class="stat-bar-fill ${isKing ? 'gold' : ''}" style="width:${pct}%"></div></div>
            <span class="tabular" style="width:36px;text-align:right;font-weight:700;font-size:13px;">${h.hosted_count}</span>
          </div>
          ${favHtml}
        </div>
      `;
    })
    .join('');

  const selloutRowsHtml = selloutStats
    .map((s) => {
      const pct = maxSellouts > 0 ? Math.round((s.sellout_count / maxSellouts) * 100) : 0;
      const isShame = maxSellouts > 0 && shameSlugs.has(s.user_slug);
      return `
        <div style="display:flex;align-items:center;gap:10px;padding:7px 0;">
          ${avatarHtml(s.user_slug, s.user_name, 'sm')}
          <div style="width:110px;display:flex;align-items:center;gap:5px;flex-shrink:0;">
            <span style="font-weight:${isShame ? '750' : '600'};font-size:13px;">${esc(s.user_name)}</span>
            ${isShame ? `<span class="badge badge-shame" style="padding:1px 6px;font-size:10px;">👑 Shame</span>` : ''}
          </div>
          <div class="stat-bar-track"><div class="stat-bar-fill shame" style="width:${pct}%"></div></div>
          <span class="tabular" style="width:36px;text-align:right;font-weight:700;font-size:13px;">${s.sellout_count}</span>
        </div>
      `;
    })
    .join('');

  const recentSelloutHtml = recentSellouts.length
    ? `
      <div class="sellout-log-list">
        <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:var(--muted);">Recent sellouts</div>
        ${recentSellouts
          .slice(0, 5)
          .map(
            (item) => `
          <div class="sellout-log-item">
            <div style="min-width:0;">
              <strong>${esc(item.user_name)}</strong>
              <span style="color:var(--muted);"> · ${fmtShortDate(item.dinner_date)} (${esc(item.host_label)}’s week)</span>
              ${item.note ? `<div style="color:var(--muted);margin-top:2px;">“${esc(item.note)}”</div>` : ''}
            </div>
            <span class="badge badge-shame" style="flex-shrink:0;">Sold out</span>
          </div>
        `,
          )
          .join('')}
      </div>
    `
    : `<div style="font-size:12px;color:var(--muted);margin-top:10px;">No sellouts logged yet. Tapping “Can’t make it” or tagging a no-show starts the leaderboard.</div>`;

  const tueRate = b.stats?.recent_weeks
    ? Math.round((b.stats.recent_tuesdays / b.stats.recent_weeks) * 100)
    : 76;

  return `
    ${renderCrewSubnav('crew')}
    <div class="crew-crowns-grid">
      <section class="crown-card king">
        <div class="card-kicker" style="margin-bottom:0;">
          <span>👑 King of Hosting · All-Time</span>
          <span class="badge badge-gold tabular">${topHostCount}× hosted</span>
        </div>
        ${kingCardBody}
      </section>
      <section class="crown-card shame">
        <div class="card-kicker" style="margin-bottom:0;">
          <span>👑 Crown of Shame · Biggest Sellout</span>
          <span class="badge ${maxSellouts > 0 ? 'badge-shame' : 'badge-muted'} tabular">${maxSellouts > 0 ? `${maxSellouts} ${maxSellouts === 1 ? 'sellout' : 'sellouts'}` : '0 sellouts'}</span>
        </div>
        ${shameCardBody}
      </section>
    </div>
    <div class="crew-grid">
      <div class="stack">
        <section class="card">
          <div class="card-kicker"><span>Rotation order</span><button class="link-btn" data-action="goto-tab" data-target="rotation">Edit rotation →</button></div>
          <div class="list-clean">${rotHtml}</div>
        </section>
        <section class="card">
          <div class="card-kicker"><span>Hosted all-time</span><span>Since 2011 records</span></div>
          ${leaderHtml}
          <div style="font-size:12px;color:var(--muted);margin-top:10px;">Tuesday nights since 2025: <strong class="tabular">${tueRate}%</strong></div>
        </section>
      </div>
      <div class="stack">
        <section class="card">
          <div class="card-kicker">
            <span>Crew favorite spots</span>
            <span>Most picked when hosting</span>
          </div>
          <div class="list-clean">
            ${hostStats
              .filter((h) => h.favorite_place)
              .map(
                (h) => `
                <div class="row-item" style="padding:8px 0;">
                  <div style="display:flex;align-items:center;gap:8px;min-width:0;">
                    ${avatarHtml(h.host_slug, h.host_label, 'sm')}
                    <div style="min-width:0;">
                      <div style="font-weight:650;font-size:13px;line-height:1.2;">${esc(h.host_label)}</div>
                      <div style="font-size:12px;color:var(--muted);margin-top:2px;">
                        <button class="link-btn" data-action="focus-place" data-place-id="${h.favorite_place.restaurant_id}" style="font-weight:600;padding:0;text-align:left;">
                          ${esc(h.favorite_place.restaurant_name)}
                        </button>
                      </div>
                    </div>
                  </div>
                  <div style="text-align:right;flex-shrink:0;">
                    <span class="badge badge-star tabular">${h.favorite_place.times_picked}× hosted</span>
                    ${h.favorite_place.last_picked ? `<div style="font-size:10px;color:var(--muted);margin-top:2px;">Last: ${fmtShortDate(h.favorite_place.last_picked)}</div>` : ''}
                  </div>
                </div>
              `,
              )
              .join('')}
          </div>
        </section>
        <section class="card">
          <div class="card-kicker">
            <span>Sellout tracker · From Nov 2026</span>
            <button class="link-btn" data-action="open-sellout-modal">Log / edit →</button>
          </div>
          ${selloutRowsHtml}
          ${recentSelloutHtml}
        </section>
      </div>
    </div>
  `;
}

function initTonightMap() {
  const el = document.getElementById('tonight-map');
  const place = state.bootstrap?.thisWeek?.place;
  if (!el || !place || typeof maplibregl === 'undefined') return;

  const lat = place.lat ?? 37.6872;
  const lng = place.lng ?? -97.3301;
  const map = new maplibregl.Map({
    container: el,
    style: OSM_STYLE,
    center: [lng, lat],
    zoom: place.lat ? 14 : 11,
    attributionControl: false,
  });
  if (place.lat && place.lng) {
    const pin = document.createElement('div');
    pin.className = 'place-pin';
    pin.style.width = '18px';
    pin.style.height = '18px';
    new maplibregl.Marker({ element: pin }).setLngLat([lng, lat]).addTo(map);
  }
  state.mapInstances.push(map);
}

function initPlacesMap() {
  const el = document.getElementById('places-map');
  if (!el || typeof maplibregl === 'undefined') return;

  const filtered = getFilteredPlaces();
  const allGeocoded = filtered.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
  const selected =
    allGeocoded.find((p) => p.id === state.selectedPlaceId) ||
    state.places.find((p) => p.id === state.selectedPlaceId && Number.isFinite(p.lat));
  // Cap rendered DOM pins on huge untried views while keeping selected + current page visible
  let geocoded = allGeocoded;
  if (allGeocoded.length > 160) {
    const startIdx = (state.placesPage - 1) * PLACES_PAGE_SIZE;
    const priorityIds = new Set(filtered.slice(startIdx, startIdx + PLACES_PAGE_SIZE).map((p) => p.id));
    if (selected) priorityIds.add(selected.id);
    const prioritized = allGeocoded.filter((p) => priorityIds.has(p.id));
    const rest = allGeocoded.filter((p) => !priorityIds.has(p.id));
    geocoded = [...prioritized, ...rest].slice(0, 160);
  }
  const center = selected ? [selected.lng, selected.lat] : [-97.295, 37.687];
  const map = new maplibregl.Map({
    container: el,
    style: OSM_STYLE,
    center,
    zoom: selected ? 13 : 11,
  });

  for (const p of geocoded) {
    const sz = p.visit_count > 0 ? Math.min(24, Math.max(10, 9 + Math.round(Math.sqrt(p.visit_count) * 2.5))) : 10;
    const pin = document.createElement('div');
    pin.className = `place-pin${p.is_closed ? ' is-closed' : (p.visit_count || 0) === 0 ? ' is-untried' : ''}`;
    pin.style.width = `${sz}px`;
    pin.style.height = `${sz}px`;
    if (p.id === state.selectedPlaceId) {
      pin.style.transform = 'scale(1.25)';
      pin.style.zIndex = '5';
    }
    const gmaps = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(p.address || p.name)}`;
    const statusTag = p.is_closed ? 'Closed · ' : (p.visit_count || 0) === 0 ? 'Untried · ' : '';
    const popupHtml = `
      <div style="font-family:var(--sys);font-size:13px;max-width:220px;">
        <strong style="display:block;margin-bottom:3px;">${esc(p.name)}</strong>
        <div style="color:#71717a;font-size:12px;margin-bottom:6px;">${statusTag}${p.cuisine ? `${esc(p.cuisine)} · ` : ''}${p.avg_rating != null ? `★ ${Number(p.avg_rating).toFixed(1)} · ` : ''}${p.visit_count} visits · ${esc(p.address || p.city)}</div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;">
          <a href="${esc(gmaps)}" target="_blank" rel="noopener" style="color:#e5484d;font-weight:600;">Directions ↗</a>
          ${hasEbReview(p) ? `<a href="${esc(p.eb_review_url)}" target="_blank" rel="noopener" style="color:#e5484d;font-weight:600;">E.B. Review ↗</a>` : ''}
        </div>
      </div>
    `;
    const marker = new maplibregl.Marker({ element: pin })
      .setLngLat([p.lng, p.lat])
      .setPopup(new maplibregl.Popup({ offset: 12 }).setHTML(popupHtml))
      .addTo(map);
    if (p.id === state.selectedPlaceId) {
      marker.togglePopup();
    }
  }

  // Default view: frame every geocoded pin so nothing sits off-screen
  if (!selected && geocoded.length > 1) {
    const bounds = new maplibregl.LngLatBounds();
    for (const p of geocoded) bounds.extend([p.lng, p.lat]);
    map.fitBounds(bounds, { padding: 44, maxZoom: 13, duration: 0 });
  } else if (!selected && geocoded.length === 1) {
    map.jumpTo({ center: [geocoded[0].lng, geocoded[0].lat], zoom: 13 });
  }

  state.mapInstances.push(map);
}

function buildPaginationItems(currentPage, totalPages) {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages = new Set([1, totalPages, currentPage - 1, currentPage, currentPage + 1]);
  const sorted = [...pages].filter((p) => p >= 1 && p <= totalPages).sort((a, b) => a - b);
  const items = [];
  for (let i = 0; i < sorted.length; i++) {
    if (i > 0 && sorted[i] - sorted[i - 1] > 1) items.push('...');
    items.push(sorted[i]);
  }
  return items;
}

function renderPlacesPagination(page, totalPages) {
  if (totalPages <= 1) return '';
  const items = buildPaginationItems(page, totalPages);
  const pageBtns = items
    .map((item) =>
      item === '...'
        ? '<span class="page-ellipsis" aria-hidden="true">…</span>'
        : `<button class="page-btn ${item === page ? 'active' : ''}" data-action="places-page" data-page="${item}" aria-label="Page ${item}"${item === page ? ' aria-current="page"' : ''}>${item}</button>`,
    )
    .join('');
  return `
    <nav class="pagination-bar" aria-label="Places pagination">
      <button class="page-btn page-nav" data-action="places-page" data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''}>← Prev</button>
      <div class="page-numbers">${pageBtns}</div>
      <button class="page-btn page-nav" data-action="places-page" data-page="${page + 1}" ${page >= totalPages ? 'disabled' : ''}>Next →</button>
    </nav>
  `;
}

function render() {
  const activeEl = document.activeElement;
  const activeId = activeEl?.id;
  const isSearchInput = activeId === 'places-search' || activeId === 'beer-search';
  const selStart = isSearchInput ? activeEl.selectionStart : null;
  const selEnd = isSearchInput ? activeEl.selectionEnd : null;

  clearMaps();
  const main = document.getElementById('main-content');
  if (!state.bootstrap) return;
  if (state.tab === 'week') {
    main.innerHTML = renderWeekView();
    requestAnimationFrame(initTonightMap);
    if (state.focusNightReason) {
      state.focusNightReason = false;
      if (!('ontouchstart' in window)) {
        requestAnimationFrame(() => document.getElementById('night-vote-reason')?.focus({ preventScroll: true }));
      }
    }
  } else if (state.tab === 'history') {
    main.innerHTML = renderHistoryView();
  } else if (state.tab === 'places') {
    main.innerHTML = renderPlacesView();
    requestAnimationFrame(initPlacesMap);
    if (state.selectedPlaceId) loadPlaceReviews(state.selectedPlaceId);
    if (activeId === 'places-search') {
      const searchEl = document.getElementById('places-search');
      if (searchEl) {
        searchEl.focus({ preventScroll: true });
        if (selStart !== null && selEnd !== null) {
          searchEl.setSelectionRange(selStart, selEnd);
        }
      }
    }
  } else if (state.tab === 'rotation') {
    main.innerHTML = renderRotationView();
  } else if (state.tab === 'crew') {
    main.innerHTML = renderCrewView();
  } else if (state.tab === 'beers') {
    main.innerHTML = renderBeerView();
    if (activeId === 'beer-search') {
      const searchEl = document.getElementById('beer-search');
      if (searchEl) {
        searchEl.focus({ preventScroll: true });
        if (selStart !== null && selEnd !== null) {
          searchEl.setSelectionRange(selStart, selEnd);
        }
      }
    }
  }
}

function showWalkthrough(step = 0) {
  state.walkStep = step;
  const b = state.bootstrap;
  const steps = [
    {
      title: 'Welcome to Man Night',
      body: `<p class="hero-sub">Established 2007. We now have <strong>${b.stats?.total_dinners ?? 614} dinners</strong> and <strong>${b.stats?.total_places ?? 225} Wichita &amp; Derby restaurants</strong> on the books—no more scrolling old calendar threads.</p>`,
    },
    {
      title: 'How a week works',
      body: `<div style="font-size:14px;line-height:1.6;color:var(--muted);margin-bottom:16px;">
        <div><strong style="color:var(--ink);">Pick or Poll Anytime</strong> · Hosts can pick a restaurant or start a place poll ahead of time—the Tuesday/Wednesday vote stays open alongside it (or skip voting).</div>
        <div><strong style="color:var(--ink);">Sun 10:00 AM</strong> · Night vote opens (Tue vs Wed; Tuesday wins ties at Tue noon).</div>
        <div><strong style="color:var(--ink);">Noon Rule</strong> · Unpicked by 12:00 PM on dinner day? App draws <strong>4 random places</strong> (skipping last 8 weeks) until 4:00 PM.</div>
        <div><strong style="color:var(--ink);">30 min &amp; 5 min before dinner</strong> · Get a 30-min reminder to add any extra people, then a 5-min headcount with Google Maps directions.</div>
      </div>`,
    },
    {
      title: 'The rotation',
      body: `<p class="hero-sub">Turns rotate through <strong>${esc((b.users || []).filter((u) => u.is_rotation).map((u) => u.name).join(' → ') || 'Chuck → Jacob → Eric → Tyler → Heath')}</strong>. Busy a week or want to change the lineup? Reorder, pass, or swap turns anytime in <strong>Rotation</strong>.</p>`,
    },
    {
      title: 'Install app & turn on alerts',
      body: `
        <p class="hero-sub" style="margin-bottom:10px;">Add Man Night to your phone Home Screen so it launches full-screen and delivers push alerts.</p>
        <div class="install-guide-grid">
          <div class="install-platform-card">
            <div class="install-platform-title"> iPhone / iPad (Safari)</div>
            <ol class="install-step-list">
              <li>Open in <strong>Safari</strong> (push alerts require Safari on iOS).</li>
              <li>Tap <strong>Share</strong> (square with ↑) at the bottom bar.</li>
              <li>Tap <strong>Add to Home Screen</strong> → <strong>Add</strong>.</li>
              <li>Launch <strong>Man Night</strong> from Home Screen, then tap Enable Push.</li>
            </ol>
          </div>
          <div class="install-platform-card">
            <div class="install-platform-title">🤖 Android (Chrome)</div>
            <ol class="install-step-list">
              <li>Open in <strong>Chrome</strong>.</li>
              <li>Tap <strong>⋮ Menu</strong> (top right) → <strong>Install app</strong> or <strong>Add to Home screen</strong>.</li>
              <li>Confirm <strong>Install</strong>, open from Home screen, and allow alerts.</li>
            </ol>
          </div>
        </div>
        <div class="btn-row" style="margin-top:10px;">
          ${state.deferredInstallPrompt ? `<button class="btn btn-primary btn-sm" data-action="trigger-native-install">Install App Now</button>` : ''}
          ${!(isIosSafari() && !isStandalonePwa()) ? `<button class="btn btn-primary btn-sm" data-action="walk-enable-push">Enable notifications</button>` : ''}
        </div>
      `,
    },
  ];
  const cur = steps[step];
  const dots = steps.map((_, i) => `<span class="walk-dot ${i === step ? 'on' : ''}"></span>`).join('');
  openModal(`
    <div class="walk-dots">${dots}</div>
    <h2 class="hero-title" style="font-size:22px;">${esc(cur.title)}</h2>
    ${cur.body}
    <div class="btn-row" style="justify-content:space-between;margin-top:16px;">
      <button class="btn btn-secondary btn-sm" data-action="walk-close">Skip</button>
      <div class="btn-row">
        ${step > 0 ? `<button class="btn btn-outline btn-sm" data-action="walk-prev">Back</button>` : ''}
        ${step < steps.length - 1
          ? `<button class="btn btn-primary btn-sm" data-action="walk-next">Next</button>`
          : `<button class="btn btn-primary btn-sm" data-action="walk-close">Done</button>`}
      </div>
    </div>
  `);
}

function openInstallGuideModal() {
  const standalone = isStandalonePwa();
  openModal(`
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">
      <h2 class="hero-title" style="font-size:20px;margin:0;">Install Man Night App</h2>
      <span class="badge ${standalone ? 'badge-ok' : 'badge-muted'}">${standalone ? '✓ Installed' : 'Browser mode'}</span>
    </div>
    <p class="hero-sub" style="margin-bottom:12px;">Install Man Night to your Home Screen like a native app and get push notifications for votes, picks, and dinner reminders.</p>
    ${
      state.deferredInstallPrompt
        ? `<div class="host-shortcut-box" style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
             <span><strong>Android / Chrome ready:</strong> 1-tap install is available right now.</span>
             <button class="btn btn-primary btn-sm" data-action="trigger-native-install">Install App Now</button>
           </div>`
        : ''
    }
    <div class="install-guide-grid">
      <div class="install-platform-card">
        <div class="install-platform-title"> iPhone &amp; iPad (Safari)</div>
        <ol class="install-step-list">
          <li>Open <code>dinner.tylermiranda.com</code> in <strong>Safari</strong> (iOS requires Safari—not Chrome or in-app browsers—to install web apps &amp; push alerts).</li>
          <li>Tap the <strong>Share</strong> icon (box with an upward arrow ↑) in Safari’s bottom toolbar.</li>
          <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
          <li>Tap <strong>Add</strong> in the top-right corner.</li>
          <li>Open the new <strong>Man Night</strong> icon from your Home Screen, sign in once if prompted, then tap your profile menu (top right) → <strong>Settings → Enable push</strong>.</li>
        </ol>
      </div>
      <div class="install-platform-card">
        <div class="install-platform-title">🤖 Android (Chrome)</div>
        <ol class="install-step-list">
          <li>Open <code>dinner.tylermiranda.com</code> in <strong>Google Chrome</strong>.</li>
          <li>If prompted at the top/bottom, tap <strong>Install</strong> (or tap the <strong>Install App Now</strong> button above).</li>
          <li>Otherwise tap Chrome’s <strong>⋮ menu</strong> (top-right corner).</li>
          <li>Tap <strong>Install app</strong> (or <strong>Add to Home screen</strong>) → confirm <strong>Install</strong>.</li>
          <li>Launch <strong>Man Night</strong> from your Home screen and allow notifications when prompted.</li>
        </ol>
      </div>
    </div>
    <div class="btn-row" style="justify-content:flex-end;margin-top:12px;">
      <button class="btn btn-secondary btn-sm" data-action="close-modal">Close</button>
    </div>
  `);
}

async function openPlacePickerModal(mode, dinnerId = null, dinnerDate = null, opts = {}) {
  await loadPlacesIfNeeded();
  const hostLabel = opts.hostLabel ? `${opts.hostLabel}’s dinner` : 'this week’s dinner';
  const title =
    mode === 'backfill'
      ? `Add place for ${fmtDate(dinnerDate)}`
      : `Pick place for ${hostLabel}${dinnerDate ? ` (${fmtShortDate(dinnerDate)})` : ''}`;

  state.pickerDay = normalizeWeekdayUi(opts.dayOfWeek);
  let daySelectorHtml = '';
  if (mode === 'pick') {
    if (opts.nightOpen) {
      state.pickerAllowKeepNightVote = true;
      state.pickerKeepNightVote = true;
      daySelectorHtml = `
        <div style="font-size:12px;font-weight:700;color:var(--muted);margin-bottom:6px;">Tue/Wed night vote</div>
        <div class="day-toggle-group" id="picker-vote-mode-group">
          <button type="button" class="day-toggle-btn active" data-action="set-picker-vote-mode" data-keep="1">Keep Tue/Wed vote open</button>
          <button type="button" class="day-toggle-btn" data-action="set-picker-vote-mode" data-keep="0">Skip vote &amp; lock night now</button>
        </div>
        <div id="picker-day-wrap" style="display:none;">
          <div style="font-size:12px;font-weight:700;color:var(--muted);margin-bottom:6px;">Which night?</div>
          <div class="day-toggle-group" id="picker-day-group">
            <button type="button" class="day-toggle-btn ${state.pickerDay === 'Tuesday' ? 'active' : ''}" data-action="set-picker-day" data-day="Tuesday">Tuesday (Default)</button>
            <button type="button" class="day-toggle-btn ${state.pickerDay === 'Wednesday' ? 'active' : ''}" data-action="set-picker-day" data-day="Wednesday">Wednesday</button>
          </div>
        </div>
      `;
    } else {
      state.pickerAllowKeepNightVote = false;
      state.pickerKeepNightVote = false;
      const targetDinner =
        state.bootstrap?.thisWeek?.dinner?.id === dinnerId
          ? state.bootstrap.thisWeek.dinner
          : (state.bootstrap?.upcoming || []).find((u) => u.id === dinnerId);
      const timeLabel = fmtTime(targetDinner?.start_time);
      daySelectorHtml = `
        <div class="host-shortcut-box">
          <strong>Confirming spot for ${esc(state.pickerDay)}, ${fmtShortDate(dinnerDate)} · ${timeLabel}.</strong>
        </div>
        <div style="font-size:12px;font-weight:700;color:var(--muted);margin-bottom:6px;">Which night?</div>
        <div class="day-toggle-group" id="picker-day-group">
          <button type="button" class="day-toggle-btn ${state.pickerDay === 'Tuesday' ? 'active' : ''}" data-action="set-picker-day" data-day="Tuesday">Tuesday (Default)</button>
          <button type="button" class="day-toggle-btn ${state.pickerDay === 'Wednesday' ? 'active' : ''}" data-action="set-picker-day" data-day="Wednesday">Wednesday</button>
        </div>
      `;
    }
  } else {
    state.pickerAllowKeepNightVote = false;
    state.pickerKeepNightVote = false;
  }

  const luckyBarHtml =
    mode === 'pick'
      ? `
        <div class="lucky-inline-bar">
          <span style="font-size:12px;font-weight:700;color:var(--muted);">Can’t think of a spot?</span>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button type="button" class="btn btn-lucky btn-sm" data-action="open-lucky" data-lucky-mode="pick" data-dinner-id="${dinnerId || ''}" data-day="${esc(state.pickerDay)}" data-host="${esc(opts.hostLabel || '')}" data-date="${esc(dinnerDate || '')}" data-night-open="${opts.nightOpen ? '1' : ''}">🎲 I’m Feeling Lucky</button>
            <button type="button" class="btn btn-outline btn-sm" data-action="open-lucky" data-lucky-mode="poll" data-dinner-id="${dinnerId || ''}" data-day="${esc(state.pickerDay)}" data-host="${esc(opts.hostLabel || '')}" data-date="${esc(dinnerDate || '')}" data-night-open="${opts.nightOpen ? '1' : ''}">🎲 Random poll</button>
          </div>
        </div>
      `
      : '';

  const openCount = state.places.filter((p) => !p.is_closed).length;
  state.pickerFilter = 'all';
  const pickerFilterBarHtml =
    mode !== 'backfill'
      ? `
        <div class="filter-pills" id="picker-filter-pills" style="margin-bottom:8px;">
          <button type="button" class="filter-pill active" data-action="set-picker-filter" data-mode="${mode}" data-dinner-id="${dinnerId || ''}" data-filter="all">All open (${openCount})</button>
          <button type="button" class="filter-pill" data-action="set-picker-filter" data-mode="${mode}" data-dinner-id="${dinnerId || ''}" data-filter="visited">Visited</button>
          <button type="button" class="filter-pill" data-action="set-picker-filter" data-mode="${mode}" data-dinner-id="${dinnerId || ''}" data-filter="untried">🆕 New &amp; Untried</button>
        </div>
      `
      : '';

  openModal(`
    <h2 class="hero-title" style="font-size:20px;margin-bottom:10px;">${esc(title)}</h2>
    ${daySelectorHtml}
    ${luckyBarHtml}
    ${pickerFilterBarHtml}
    <input id="picker-q" class="input" style="width:100%;margin-bottom:10px;" placeholder="Search ${mode === 'backfill' ? state.places.length : openCount} spots by name, street, or cuisine…" />
    <div id="picker-results" style="max-height:280px;overflow-y:auto;display:flex;flex-direction:column;gap:6px;margin-bottom:14px;"></div>
    <div style="border-top:1px solid var(--line);padding-top:12px;">
      <div style="font-size:12px;font-weight:700;color:var(--muted);margin-bottom:6px;">Not in the list yet?</div>
      <div style="display:flex;gap:8px;">
        <input id="picker-new-name" class="input" style="flex:1;min-height:36px;" placeholder="New restaurant name" />
        <button class="btn btn-sm btn-primary" data-action="picker-create-and-use" data-mode="${mode}" data-dinner-id="${dinnerId || ''}">Add &amp; pick</button>
      </div>
    </div>
    <div style="margin-top:12px;text-align:right;">
      <button class="btn btn-secondary btn-sm" data-action="close-modal">Cancel</button>
    </div>
  `);
  renderPickerOptions(mode, dinnerId, '');
}

function renderPickerOptions(mode, dinnerId, q) {
  const container = document.getElementById('picker-results');
  if (!container) return;
  const term = q.trim().toLowerCase();
  let pool = mode === 'backfill' ? state.places : state.places.filter((p) => !p.is_closed);
  if (mode !== 'backfill') {
    if (state.pickerFilter === 'visited') {
      pool = pool.filter((p) => (p.visit_count || 0) > 0);
    } else if (state.pickerFilter === 'untried') {
      pool = [...pool]
        .filter((p) => (p.visit_count || 0) === 0)
        .sort(
          (a, b) =>
            Number(isNewDiscovery(b)) - Number(isNewDiscovery(a)) ||
            (b.discovered_at || '').localeCompare(a.discovered_at || '') ||
            a.name.localeCompare(b.name),
        );
    }
  }
  const filtered = (term ? pool.filter((p) => placeMatchesQuery(p, term)) : pool).slice(0, 40);

  container.innerHTML = filtered.length
    ? filtered
        .map((p) => {
          const badge = p.is_closed
            ? '<span class="badge badge-closed">Closed</span>'
            : isNewDiscovery(p)
              ? '<span class="badge badge-new">New</span>'
              : (p.visit_count || 0) === 0
                ? '<span class="badge badge-untried">Untried</span>'
                : `<span class="badge badge-muted tabular">${p.visit_count}×</span>`;
          const sub = [p.cuisine ? esc(p.cuisine) : '', esc(p.address || p.city)].filter(Boolean).join(' · ');
          return `
      <button class="place-card-row ${p.is_closed ? 'is-closed' : ''}" data-action="confirm-place-choice" data-mode="${mode}" data-dinner-id="${dinnerId || ''}" data-place-id="${p.id}">
        <div class="place-card-info">
          <div class="place-name">${esc(p.name)}</div>
          <div class="place-addr">${sub}</div>
        </div>
        ${badge}
      </button>
    `;
        })
        .join('')
    : '<div style="font-size:13px;color:var(--muted);padding:10px 4px;">No matching spots found.</div>';
}

function renderPollBuilderBody() {
  const tray = document.getElementById('poll-selected-tray');
  const results = document.getElementById('poll-results');
  const launchBtn = document.getElementById('poll-launch-btn');
  if (!tray || !results) return;

  const selectedSet = new Set(state.pollCandidateIds);
  const selectedPlaces = state.pollCandidateIds
    .map((id) => state.places.find((p) => p.id === id))
    .filter(Boolean);

  tray.innerHTML = selectedPlaces.length
    ? selectedPlaces
        .map(
          (p) => `
          <span class="poll-chip">
            ${esc(p.name)}
            <button type="button" data-action="remove-poll-chip" data-place-id="${p.id}" aria-label="Remove ${esc(p.name)}">✕</button>
          </span>
        `,
        )
        .join('')
    : '<span style="font-size:12px;color:var(--muted);">Select 2–6 places below (or tap 🎲 I’m Feeling Lucky).</span>';

  let openPool = state.places.filter((p) => !p.is_closed || selectedSet.has(p.id));
  if (state.pollFilter === 'visited') {
    openPool = openPool.filter((p) => (p.visit_count || 0) > 0 || selectedSet.has(p.id));
  } else if (state.pollFilter === 'untried') {
    openPool = [...openPool]
      .filter((p) => ((p.visit_count || 0) === 0 && !p.is_closed) || selectedSet.has(p.id))
      .sort(
        (a, b) =>
          Number(selectedSet.has(b.id)) - Number(selectedSet.has(a.id)) ||
          Number(isNewDiscovery(b)) - Number(isNewDiscovery(a)) ||
          (b.discovered_at || '').localeCompare(a.discovered_at || '') ||
          a.name.localeCompare(b.name),
      );
  }

  const term = state.pollSearchQuery.trim().toLowerCase();
  const matching = term
    ? openPool.filter((p) => placeMatchesQuery(p, term))
    : state.pollFilter === 'untried'
      ? openPool
      : [...selectedPlaces, ...openPool.filter((p) => !selectedSet.has(p.id))];
  const visible = matching.slice(0, 40);

  results.innerHTML = visible.length
    ? visible
        .map((p) => {
          const isSel = selectedSet.has(p.id);
          const badge = isSel
            ? '<span class="badge badge-ok">✓ In poll</span>'
            : p.is_closed
              ? '<span class="badge badge-closed">Closed</span>'
              : isNewDiscovery(p)
                ? '<span class="badge badge-new">New</span>'
                : (p.visit_count || 0) === 0
                  ? '<span class="badge badge-untried">Untried</span>'
                  : `<span class="badge badge-muted tabular">${p.visit_count}×${p.avg_rating != null ? ` · ★ ${Number(p.avg_rating).toFixed(1)}` : ''}</span>`;
          const sub = [p.cuisine ? esc(p.cuisine) : '', esc(p.address || p.city)].filter(Boolean).join(' · ');
          return `
        <button type="button" class="place-card-row ${isSel ? 'selected' : ''}" data-action="toggle-poll-place" data-place-id="${p.id}">
          <div class="place-card-info">
            <div class="place-name">${esc(p.name)}</div>
            <div class="place-addr">${sub}</div>
          </div>
          ${badge}
        </button>
      `;
        })
        .join('')
    : '<div style="font-size:13px;color:var(--muted);padding:10px 4px;">No matching open spots found.</div>';

  if (launchBtn) {
    const count = state.pollCandidateIds.length;
    launchBtn.textContent = `Launch poll (${count})`;
    launchBtn.disabled = count < 2;
  }
}

async function openPollBuilderModal(dinnerId, presetIds = null) {
  await loadPlacesIfNeeded();
  const activeDinner = state.bootstrap?.thisWeek?.dinner;
  const target =
    activeDinner?.id === dinnerId
      ? activeDinner
      : (state.bootstrap?.upcoming || []).find((u) => u.id === dinnerId) || activeDinner;
  if (!target) return;

  const nightOpen = !target.night_locked_at && (target.status === 'scheduled' || target.status === 'night_poll');
  const dayOfWeek = normalizeWeekdayUi(target.day_of_week);
  const existingIds = parsePollIds(target.noon_draw_ids);
  state.pollCandidateIds = Array.isArray(presetIds) ? presetIds.slice(0, 6) : existingIds.slice(0, 6);
  state.pollSearchQuery = '';
  state.pollFilter = 'all';
  const isEditing = !Array.isArray(presetIds) && existingIds.length >= 2;
  const openCount = state.places.filter((p) => !p.is_closed).length;

  openModal(`
    <h2 class="hero-title" style="font-size:20px;margin-bottom:6px;">${isEditing ? 'Edit place poll' : 'Create place poll'} for ${esc(target.host_label)}’s dinner (${fmtShortDate(target.dinner_date)})</h2>
    <p class="hero-sub" style="margin-bottom:10px;font-size:13px;">${
      nightOpen
        ? 'The Tuesday/Wednesday night vote stays open — members can vote on both day and place.'
        : `Vote opens immediately for ${esc(dayOfWeek)} · ${fmtShortDate(target.dinner_date)}.`
    }</p>
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">
      <span style="font-size:12px;font-weight:700;color:var(--muted);">Poll options (2–6 places)</span>
      <button type="button" class="btn btn-lucky btn-sm" style="min-height:28px;padding:3px 10px;font-size:12px;" data-action="poll-fill-random" data-dinner-id="${target.id}">🎲 I’m Feeling Lucky</button>
    </div>
    <div id="poll-selected-tray" class="poll-tray"></div>
    <div class="filter-pills" id="poll-filter-pills" style="margin-bottom:8px;">
      <button type="button" class="filter-pill active" data-action="set-poll-filter" data-filter="all">All open (${openCount})</button>
      <button type="button" class="filter-pill" data-action="set-poll-filter" data-filter="visited">Visited</button>
      <button type="button" class="filter-pill" data-action="set-poll-filter" data-filter="untried">🆕 New &amp; Untried</button>
    </div>
    <input id="poll-q" class="input" style="width:100%;margin-bottom:10px;" placeholder="Search ${openCount} open spots by name, street, or cuisine…" />
    <div id="poll-results" style="max-height:240px;overflow-y:auto;display:flex;flex-direction:column;gap:6px;margin-bottom:12px;"></div>
    <div style="border-top:1px solid var(--line);padding-top:10px;margin-bottom:12px;">
      <div style="font-size:12px;font-weight:700;color:var(--muted);margin-bottom:6px;">Add a new spot to poll?</div>
      <div style="display:flex;gap:8px;">
        <input id="poll-new-name" class="input" style="flex:1;min-height:36px;" placeholder="New restaurant name" />
        <button type="button" class="btn btn-sm btn-outline" data-action="poll-create-and-add">Add to poll</button>
      </div>
    </div>
    <div class="btn-row" style="justify-content:flex-end;">
      <button type="button" class="btn btn-secondary btn-sm" data-action="close-modal">Cancel</button>
      <button type="button" id="poll-launch-btn" class="btn btn-primary btn-sm" data-action="submit-place-poll" data-dinner-id="${target.id}" data-night-open="${nightOpen ? '1' : '0'}" data-day="${esc(dayOfWeek)}">Launch poll (${state.pollCandidateIds.length})</button>
    </div>
  `);
  renderPollBuilderBody();
}

function renderLuckyModalContent() {
  const container = document.getElementById('lucky-modal-body');
  if (!container) return;

  const todayIso = getTodayCentralIso();
  const hostLabel = state.luckyHostLabel ? `${state.luckyHostLabel}’s dinner` : 'this week’s dinner';
  const poolDefs = [
    { id: 'any', label: 'Visited spots' },
    { id: 'regulars', label: '🔥 Regulars 5+' },
    { id: 'comeback', label: '🕰️ Comeback due' },
    { id: 'top_rated', label: '⭐ Top rated' },
    { id: 'untried', label: '🆕 Untried' },
  ];

  const poolPillsHtml = poolDefs
    .map(
      (p) =>
        `<button type="button" class="filter-pill ${state.luckyPool === p.id ? 'active' : ''}" data-action="set-lucky-pool" data-pool="${p.id}">${p.label}</button>`,
    )
    .join('');

  const countPillsHtml =
    state.luckyMode === 'poll'
      ? `
        <div class="lucky-pool-row">
          <span style="font-size:12px;font-weight:700;color:var(--muted);">Poll size:</span>
          ${[3, 4, 5, 6]
            .map(
              (n) =>
                `<button type="button" class="filter-pill ${state.luckyPollCount === n ? 'active' : ''}" data-action="set-lucky-count" data-count="${n}">${n} spots</button>`,
            )
            .join('')}
        </div>
      `
      : '';

  const targetCount = state.luckyMode === 'poll' ? state.luckyPollCount : 1;
  let poolStatusText = '';
  if (state.luckyLoading) {
    poolStatusText = 'Rolling the dice…';
  } else if (state.luckyPoolUsed === 'fallback_any') {
    poolStatusText = `Only ${state.luckyEligibleCount} matching spot(s) outside 8-week cooldown — widened to all eligible spots.`;
  } else if (state.luckyPoolUsed === 'fallback_all') {
    poolStatusText = `Fewer than ${targetCount} spots outside 8-week cooldown — widened to full venue list.`;
  } else {
    poolStatusText = `${state.luckyEligibleCount} eligible spot${state.luckyEligibleCount === 1 ? '' : 's'} outside 8-week cooldown.`;
  }

  let stageHtml = '';
  const picked = state.luckyPlaces[0] || null;
  if (state.luckyLoading) {
    stageHtml = `<div class="lucky-spot-card" style="text-align:center;color:var(--muted);">Drawing random ${state.luckyMode === 'poll' ? 'poll spots' : 'spot'}…</div>`;
  } else if (state.luckyMode === 'pick') {
    if (picked) {
      const lv = effectiveLastVisited(picked, todayIso);
      const gmaps = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(picked.address || picked.name)}`;
      stageHtml = `
        <div class="lucky-spot-card">
          <div class="card-kicker" style="margin-bottom:6px;">
            <span>🎲 Lucky Pick</span>
            <div style="display:flex;align-items:center;gap:6px;">
              ${picked.avg_rating != null ? `<span class="badge badge-star tabular">★ ${Number(picked.avg_rating).toFixed(1)}</span>` : ''}
              <span class="badge badge-muted tabular">${picked.visit_count}×</span>
            </div>
          </div>
          <div style="font-weight:800;font-size:20px;line-height:1.2;margin-bottom:4px;">${esc(picked.name)}</div>
          <div style="font-size:13px;color:var(--muted);margin-bottom:8px;">
            ${lv ? `Last visited ${fmtDate(lv)} · ` : 'Ready for a visit · '}${esc(picked.address || picked.city)}
          </div>
          <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center;">
            <a href="${esc(gmaps)}" target="_blank" rel="noopener" style="font-size:12px;font-weight:600;">Directions preview ↗</a>
            ${hasEbReview(picked) ? `<a class="eb-review-link" href="${esc(picked.eb_review_url)}" target="_blank" rel="noopener">E.B. Review ↗</a>` : ''}
          </div>
        </div>
      `;
    } else {
      stageHtml = `<div class="lucky-spot-card" style="color:var(--muted);">No eligible spots found. Try spinning again.</div>`;
    }
  } else {
    const rowsHtml = state.luckyPlaces
      .map((p) => {
        const lv = effectiveLastVisited(p, todayIso);
        const ratingTxt = p.avg_rating != null ? `★ ${Number(p.avg_rating).toFixed(1)} · ` : '';
        return `
          <div class="lucky-poll-row">
            <div style="min-width:0;">
              <div class="place-name">${esc(p.name)}</div>
              <div class="place-addr">${ratingTxt}${p.visit_count} visits · ${lv ? `Last ${fmtShortDate(lv)}` : esc(p.address || p.city)}${hasEbReview(p) ? ` · <a class="eb-review-link" href="${esc(p.eb_review_url)}" target="_blank" rel="noopener">E.B. Review ↗</a>` : ''}</div>
            </div>
            <div class="lucky-row-actions">
              <button type="button" class="lucky-icon-btn" data-action="lucky-swap-one" data-place-id="${p.id}" title="Swap this spot" aria-label="Swap ${esc(p.name)}">↻</button>
              <button type="button" class="lucky-icon-btn" data-action="lucky-remove-one" data-place-id="${p.id}" ${state.luckyPlaces.length <= 2 ? 'disabled' : ''} title="Remove from poll" aria-label="Remove ${esc(p.name)}">✕</button>
            </div>
          </div>
        `;
      })
      .join('');
    stageHtml = `
      <div class="lucky-poll-list">${rowsHtml}</div>
      <div style="display:flex;justify-content:flex-end;margin-bottom:10px;">
        <button type="button" class="link-btn" style="font-size:12px;" data-action="lucky-edit-poll" ${state.luckyPlaces.length < 2 ? 'disabled' : ''}>Customize in poll builder →</button>
      </div>
    `;
  }

  let daySelectorHtml = '';
  if (state.luckyNightOpen) {
    daySelectorHtml = `
      <div style="font-size:12px;font-weight:700;color:var(--muted);margin-bottom:6px;">Tue/Wed night vote</div>
      <div class="day-toggle-group" id="picker-vote-mode-group">
        <button type="button" class="day-toggle-btn ${state.pickerKeepNightVote ? 'active' : ''}" data-action="set-picker-vote-mode" data-keep="1">Keep Tue/Wed vote open</button>
        <button type="button" class="day-toggle-btn ${!state.pickerKeepNightVote ? 'active' : ''}" data-action="set-picker-vote-mode" data-keep="0">Skip vote &amp; lock night now</button>
      </div>
      <div id="picker-day-wrap" style="display:${state.pickerKeepNightVote ? 'none' : 'block'};">
        <div style="font-size:12px;font-weight:700;color:var(--muted);margin-bottom:6px;">Which night?</div>
        <div class="day-toggle-group" id="picker-day-group">
          <button type="button" class="day-toggle-btn ${state.pickerDay === 'Tuesday' ? 'active' : ''}" data-action="set-picker-day" data-day="Tuesday">Tuesday (Default)</button>
          <button type="button" class="day-toggle-btn ${state.pickerDay === 'Wednesday' ? 'active' : ''}" data-action="set-picker-day" data-day="Wednesday">Wednesday</button>
        </div>
      </div>
    `;
  } else {
    daySelectorHtml = `
      <div style="font-size:12px;font-weight:700;color:var(--muted);margin-bottom:6px;">Which night?</div>
      <div class="day-toggle-group" id="picker-day-group">
        <button type="button" class="day-toggle-btn ${state.pickerDay === 'Tuesday' ? 'active' : ''}" data-action="set-picker-day" data-day="Tuesday">Tuesday (Default)</button>
        <button type="button" class="day-toggle-btn ${state.pickerDay === 'Wednesday' ? 'active' : ''}" data-action="set-picker-day" data-day="Wednesday">Wednesday</button>
      </div>
    `;
  }

  const confirmBtnHtml =
    state.luckyMode === 'pick'
      ? `<button type="button" class="btn btn-primary btn-sm" data-action="lucky-confirm-pick" ${state.luckyLoading || !picked ? 'disabled' : ''}>${picked ? `Use ${esc(picked.name)}` : 'Use spot'}</button>`
      : `<button type="button" class="btn btn-primary btn-sm" data-action="lucky-confirm-poll" ${state.luckyLoading || state.luckyPlaces.length < 2 ? 'disabled' : ''}>Launch poll (${state.luckyPlaces.length})</button>`;

  container.innerHTML = `
    <h2 class="hero-title" style="font-size:20px;margin-bottom:4px;">🎲 I’m Feeling Lucky</h2>
    <p class="hero-sub" style="margin-bottom:10px;font-size:13px;">For ${esc(hostLabel)}${state.luckyDinnerDate ? ` (${fmtShortDate(state.luckyDinnerDate)})` : ''} · Skips spots visited in the last 8 weeks</p>
    <div class="day-toggle-group">
      <button type="button" class="day-toggle-btn ${state.luckyMode === 'pick' ? 'active' : ''}" data-action="set-lucky-mode" data-mode="pick">🎯 Pick 1 spot</button>
      <button type="button" class="day-toggle-btn ${state.luckyMode === 'poll' ? 'active' : ''}" data-action="set-lucky-mode" data-mode="poll">🗳️ Pick for a poll</button>
    </div>
    <div class="lucky-pool-row">${poolPillsHtml}</div>
    ${countPillsHtml}
    <div style="font-size:12px;color:var(--muted);margin-bottom:10px;">${esc(poolStatusText)}</div>
    <div id="lucky-draw-stage">${stageHtml}</div>
    ${daySelectorHtml}
    <div class="btn-row" style="justify-content:space-between;margin-top:12px;">
      <button type="button" class="btn btn-secondary btn-sm" data-action="close-modal">Cancel</button>
      <div class="btn-row">
        <button type="button" class="btn btn-lucky btn-sm" data-action="lucky-reroll" ${state.luckyLoading ? 'disabled' : ''}>${state.luckyMode === 'poll' ? '🎲 Re-roll all' : '🎲 Spin again'}</button>
        ${confirmBtnHtml}
      </div>
    </div>
  `;
}

async function runLuckyDraw() {
  state.luckyLoading = true;
  renderLuckyModalContent();
  try {
    const res = await api('/api/week/lucky', {
      method: 'POST',
      body: JSON.stringify({
        dinnerId: state.luckyDinnerId,
        mode: state.luckyMode,
        count: state.luckyMode === 'poll' ? state.luckyPollCount : 1,
        pool: state.luckyPool,
        excludeIds: state.luckySeenIds,
      }),
    });
    state.luckyPlaces = res.places || [];
    state.luckyPoolUsed = res.poolUsed || state.luckyPool;
    state.luckyEligibleCount = Number(res.eligibleCount ?? state.luckyPlaces.length);
    const drawnIds = state.luckyPlaces.map((p) => p.id);
    const prevSeen = new Set(state.luckySeenIds);
    const anyFresh = drawnIds.some((id) => !prevSeen.has(id));
    state.luckySeenIds = anyFresh
      ? [...new Set([...state.luckySeenIds, ...drawnIds])].slice(-30)
      : drawnIds;
  } catch (err) {
    toast(err.message || 'Could not draw random spots');
  } finally {
    state.luckyLoading = false;
    renderLuckyModalContent();
  }
}

async function openLuckyModal(dinnerId, opts = {}) {
  const activeDinner = state.bootstrap?.thisWeek?.dinner;
  const target =
    activeDinner?.id === dinnerId
      ? activeDinner
      : (state.bootstrap?.upcoming || []).find((u) => u.id === dinnerId) || activeDinner;
  state.luckyDinnerId = target?.id ?? dinnerId;
  state.luckyDinnerDate = opts.dinnerDate || target?.dinner_date || null;
  state.luckyHostLabel = opts.hostLabel || target?.host_label || '';
  state.luckyNightOpen =
    opts.nightOpen !== undefined
      ? Boolean(opts.nightOpen)
      : Boolean(target && !target.night_locked_at && (target.status === 'scheduled' || target.status === 'night_poll'));
  state.luckyMode = opts.mode === 'poll' ? 'poll' : 'pick';
  state.luckyPool = 'any';
  state.luckyPollCount = 4;
  state.luckyPlaces = [];
  state.luckySeenIds = [];
  state.luckyPoolUsed = 'any';
  state.luckyEligibleCount = 0;
  state.luckyLoading = true;
  state.pickerDay = normalizeWeekdayUi(opts.dayOfWeek || target?.day_of_week);
  state.pickerAllowKeepNightVote = state.luckyNightOpen;
  state.pickerKeepNightVote = state.luckyNightOpen;

  openModal('<div id="lucky-modal-body"></div>');
  renderLuckyModalContent();
  await runLuckyDraw();
}

async function refreshRecentIssuesList() {
  const el = document.getElementById('recent-issues-list');
  if (!el) return;
  try {
    const data = await api('/api/issues');
    const items = (data.issues || []).slice(0, 6);
    if (!items.length) {
      el.innerHTML = '<div style="font-size:12px;color:var(--muted);">No reports submitted yet.</div>';
      return;
    }
    el.innerHTML = items
      .map((it) => {
        const badgeCls = it.webhook_status?.includes('github') ? 'badge-ok' : 'badge-muted';
        const linkHtml = it.github_issue_url
          ? `<a href="${esc(it.github_issue_url)}" target="_blank" rel="noopener" style="font-weight:700;font-size:12px;">#${it.github_issue_number} ↗</a>`
          : `<span class="badge badge-muted">#${it.id}</span>`;
        return `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid var(--line);font-size:12px;">
            <div style="min-width:0;">
              <div style="font-weight:650;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(it.title)}</div>
              <div style="color:var(--muted);">${esc(it.category)} · <span class="badge ${badgeCls}" style="padding:1px 6px;font-size:10px;">${esc(it.webhook_status)}</span></div>
            </div>
            <div style="flex-shrink:0;">${linkHtml}</div>
          </div>
        `;
      })
      .join('');
  } catch {
    el.innerHTML = '<div style="font-size:12px;color:var(--muted);">Could not load recent reports.</div>';
  }
}

function renderIssueScreenshotPreview(prepared) {
  const el = document.getElementById('issue-screenshot-preview');
  if (!el) return;
  if (!prepared) {
    el.innerHTML =
      '<span style="font-size:12px;color:var(--muted);">📷 Attach or paste a screenshot (⌘V / Ctrl+V) — optional</span>';
    return;
  }
  el.innerHTML = `
    <span style="display:flex;align-items:center;gap:10px;width:100%;">
      <img src="${esc(prepared.dataUrl)}" alt="Screenshot preview" style="width:56px;height:56px;object-fit:cover;border-radius:8px;" />
      <span style="font-size:12px;color:var(--muted);flex:1;">Screenshot attached · ${Math.max(1, Math.round((prepared.byteSize || 0) / 1024))} KB</span>
      <button type="button" class="link-btn" data-action="remove-issue-screenshot">Remove</button>
    </span>
  `;
}

function showIssueSubmitted(issue) {
  const link = issue.github_issue_url
    ? `<a class="btn btn-primary btn-sm" href="${esc(issue.github_issue_url)}" target="_blank" rel="noopener">View GitHub issue #${issue.github_issue_number} ↗</a>`
    : '';
  const isFeature = issue.category === 'feature' || Boolean(issue.requires_approval);
  openModal(`
    <div style="text-align:center;padding:8px 4px;">
      <div style="font-size:34px;margin-bottom:8px;" aria-hidden="true">✅</div>
      <h2 class="hero-title" style="font-size:20px;margin-bottom:6px;">${isFeature ? 'Thanks — sent for review' : 'Thanks — it’s queued'}</h2>
      <p class="hero-sub" style="margin-bottom:14px;">
        ${
          issue.github_issue_url
            ? isFeature
              ? `Opened GitHub issue #${issue.github_issue_number} for review. Tyler is notified in OpenBot to approve it before it’s built.`
              : `Opened GitHub issue #${issue.github_issue_number}. OpenBot picks it up, fixes it, and redeploys automatically.`
            : `Saved as report #${issue.id} (${esc(issue.webhook_status)}).`
        }
      </p>
      <div class="btn-row" style="justify-content:center;">
        ${link}
        <button class="btn btn-secondary btn-sm" data-action="close-modal">Done</button>
      </div>
      <div style="margin-top:14px;">
        <button type="button" class="link-btn" data-action="open-report">Submit another</button>
      </div>
    </div>
  `);
}

function openReportIssueModal() {
  state.pendingIssueScreenshot = null;
  const ctx = `Tab: ${state.tab}; Week: ${state.bootstrap?.thisWeek?.dinner?.week_key || 'none'} (${state.bootstrap?.thisWeek?.dinner?.status || 'none'})`;
  openModal(`
    <h2 class="hero-title" style="font-size:20px;margin-bottom:6px;">Submit an issue or feature</h2>
    <p class="hero-sub" style="margin-bottom:14px;">Opens a GitHub issue on <code>tylermiranda/man-night</code> and queues OpenBot to fix &amp; redeploy automatically.</p>
    <div id="issue-form" class="stack" style="gap:10px;">
      <input id="issue-title" class="input" maxlength="140" placeholder="Short summary (e.g. Wrong address for Poplar)" />
      <select id="issue-category" class="select">
        <option value="bug">App bug or layout glitch</option>
        <option value="feature">Feature idea</option>
        <option value="data">Wrong venue / history data</option>
        <option value="access">Notifications / Calendar issue</option>
      </select>
      <textarea id="issue-desc" class="textarea" placeholder="What happened, or what should change?"></textarea>
      <div>
        <input id="issue-screenshot-input" class="sr-only-file" type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/*" />
        <label for="issue-screenshot-input" id="issue-screenshot-preview" class="meal-photo-dropzone" style="padding:10px 12px;"></label>
      </div>
      <div style="font-size:12px;color:var(--muted);">Context attached: <code>${esc(ctx)}</code></div>
      <div id="issue-feedback"></div>
      <div class="btn-row" style="justify-content:flex-end;">
        <button class="btn btn-secondary btn-sm" data-action="close-modal">Close</button>
        <button id="issue-submit-btn" class="btn btn-primary btn-sm" data-action="submit-issue" data-ctx="${esc(ctx)}">Submit</button>
      </div>
      <div style="margin-top:8px;padding-top:10px;border-top:1px solid var(--line);">
        <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:var(--muted);margin-bottom:4px;">Recent reports</div>
        <div id="recent-issues-list"><div style="font-size:12px;color:var(--muted);">Loading recent reports…</div></div>
      </div>
    </div>
  `);
  renderIssueScreenshotPreview(null);
  refreshRecentIssuesList();
}

function openChangeTimeModal(dinnerId) {
  const b = state.bootstrap;
  const target =
    b?.thisWeek?.dinner?.id === dinnerId
      ? b.thisWeek.dinner
      : (b?.upcoming || []).find((u) => u.id === dinnerId) || b?.thisWeek?.dinner;
  if (!target) return;
  const current = target.start_time || '18:30';
  const presets = [
    { value: '17:30', label: '5:30 PM' },
    { value: '18:00', label: '6:00 PM' },
    { value: '18:30', label: '6:30 PM' },
    { value: '19:00', label: '7:00 PM' },
    { value: '19:30', label: '7:30 PM' },
    { value: '20:00', label: '8:00 PM' },
  ];
  openModal(`
    <h2 class="hero-title" style="font-size:20px;margin-bottom:6px;">Change Dinner Time</h2>
    <p class="hero-sub" style="margin-bottom:12px;">
      Adjust start time for <strong>${esc(target.day_of_week)}, ${fmtShortDate(target.dinner_date)}</strong> (${esc(target.host_label)}’s week · currently <strong>${esc(fmtTime(current))}</strong>).
      Updates reminders, Google Calendar, and notifies the crew.
    </p>
    <div class="stack" style="gap:10px;">
      <div class="btn-row" style="gap:6px;">
        ${presets
          .map(
            (p) =>
              `<button type="button" class="btn btn-sm ${current === p.value ? 'btn-primary' : 'btn-outline'}" data-action="pick-time-preset" data-time="${p.value}">${p.label}</button>`,
          )
          .join('')}
      </div>
      <div>
        <label for="change-time-input" style="display:block;font-size:12px;font-weight:700;color:var(--muted);margin-bottom:4px;">Or pick an exact time</label>
        <input id="change-time-input" class="input" type="time" value="${esc(current)}" step="300" />
      </div>
      <div class="btn-row" style="justify-content:flex-end;margin-top:4px;">
        <button class="btn btn-secondary btn-sm" data-action="close-modal">Cancel</button>
        <button id="confirm-change-time-btn" class="btn btn-primary btn-sm" data-action="exec-change-time" data-dinner-id="${target.id}">Update time &amp; notify</button>
      </div>
    </div>
  `);
}

function openChangeNightModal(dinnerId) {
  const b = state.bootstrap;
  const target =
    b?.thisWeek?.dinner?.id === dinnerId
      ? b.thisWeek.dinner
      : (b?.upcoming || []).find((u) => u.id === dinnerId) || b?.thisWeek?.dinner;
  if (!target) return;

  const isActiveWeek = b?.thisWeek?.dinner?.id === target.id;
  const isNightOpen = !target.night_locked_at && (target.status === 'scheduled' || target.status === 'night_poll');
  const nightVotes = isActiveWeek ? b?.thisWeek?.nightVotes || [] : [];
  const tueVotes = nightVotes.filter((v) => v.choice === 'tuesday' || v.choice === 'both').length;
  const wedVotes = nightVotes.filter((v) => v.choice === 'wednesday' || v.choice === 'both').length;
  const todayIso = getTodayCentralIso();

  const dayDates = {};
  for (const day of WEEKDAYS) {
    dayDates[day] = dateForWeekdayInIsoWeek(target.dinner_date, day);
  }
  const currentDay = normalizeWeekdayUi(target.day_of_week);
  let defaultDay = currentDay;
  if (isNightOpen && isActiveWeek && wedVotes > tueVotes && dayDates.Wednesday >= todayIso) {
    defaultDay = 'Wednesday';
  } else if (isNightOpen && isActiveWeek && tueVotes > wedVotes && dayDates.Tuesday >= todayIso) {
    defaultDay = 'Tuesday';
  } else if (dayDates[currentDay] < todayIso) {
    defaultDay = WEEKDAYS.find((day) => dayDates[day] >= todayIso) || currentDay;
  }
  state.changeNightDay = defaultDay;

  const voteHintHtml =
    isActiveWeek && nightVotes.length > 0
      ? `<div class="host-shortcut-box">
           <strong>Current vote tally:</strong> Tuesday ${tueVotes} · Wednesday ${wedVotes}${
             wedVotes > tueVotes ? ' (Wednesday leading)' : tueVotes > wedVotes ? ' (Tuesday leading)' : ' (tied)'
           }
         </div>`
      : '';

  const primaryDaysHtml = ['Tuesday', 'Wednesday']
    .map((day) => {
      const iso = dayDates[day];
      const isPast = iso < todayIso;
      const isSelected = state.changeNightDay === day;
      const isCurrent = currentDay === day;
      const voteCnt = day === 'Tuesday' ? tueVotes : wedVotes;
      const subBits = [
        fmtShortDate(iso),
        isActiveWeek && nightVotes.length > 0 ? `${voteCnt} ${voteCnt === 1 ? 'vote' : 'votes'}` : '',
        isCurrent && !isNightOpen ? 'Current' : '',
      ].filter(Boolean);
      return `
        <button
          type="button"
          class="day-toggle-btn ${isSelected ? 'active' : ''}"
          data-action="pick-night-day"
          data-day="${day}"
          ${isPast ? 'disabled title="Date already passed" style="opacity:0.45;cursor:not-allowed;"' : ''}
        >
          <div>${day}</div>
          <div style="font-size:11px;font-weight:500;color:var(--muted);margin-top:2px;">${esc(subBits.join(' · '))}</div>
        </button>
      `;
    })
    .join('');

  const otherDays = ['Monday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const otherDaysHtml = otherDays
    .map((day) => {
      const iso = dayDates[day];
      const isPast = iso < todayIso;
      const isSelected = state.changeNightDay === day;
      return `
        <button
          type="button"
          class="btn btn-sm ${isSelected ? 'btn-primary' : 'btn-outline'}"
          data-action="pick-night-day"
          data-day="${day}"
          ${isPast ? 'disabled title="Date already passed" style="opacity:0.45;cursor:not-allowed;"' : ''}
        >${day.slice(0, 3)} · ${fmtShortDate(iso)}</button>
      `;
    })
    .join('');

  openModal(`
    <h2 class="hero-title" style="font-size:20px;margin-bottom:6px;">${isNightOpen ? 'Switch or Lock Night' : 'Change Dinner Night'}</h2>
    <p class="hero-sub" style="margin-bottom:12px;">
      ${isNightOpen ? 'Night poll is still open' : 'Night is currently set'} for <strong>${esc(target.day_of_week)}, ${fmtShortDate(target.dinner_date)}</strong> (${esc(target.host_label)}’s week · ${esc(fmtTime(target.start_time))}).
      ${isNightOpen ? 'Setting the night locks the poll, updates Google Calendar, and notifies the crew.' : 'Updates reminders, Google Calendar, and notifies the crew.'}
    </p>
    ${voteHintHtml}
    <div class="stack" style="gap:10px;">
      <div>
        <div style="font-size:12px;font-weight:700;color:var(--muted);margin-bottom:6px;">Main Man Night options</div>
        <div class="day-toggle-group" style="margin-bottom:0;">${primaryDaysHtml}</div>
      </div>
      <div>
        <div style="font-size:12px;font-weight:700;color:var(--muted);margin-bottom:6px;">Other night this week</div>
        <div class="btn-row" style="gap:6px;">${otherDaysHtml}</div>
      </div>
      <div class="btn-row" style="justify-content:flex-end;margin-top:4px;">
        <button class="btn btn-secondary btn-sm" data-action="close-modal">Cancel</button>
        <button id="confirm-change-night-btn" class="btn btn-primary btn-sm" data-action="exec-change-night" data-dinner-id="${target.id}">${isNightOpen ? 'Set night &amp; notify' : 'Update night &amp; notify'}</button>
      </div>
    </div>
  `);
}

function openCancelNightModal(dinnerId) {
  const b = state.bootstrap;
  const target =
    b?.thisWeek?.dinner?.id === dinnerId
      ? b.thisWeek.dinner
      : (b?.upcoming || []).find((u) => u.id === dinnerId) || b?.thisWeek?.dinner;
  if (!target) return;
  openModal(`
    <h2 class="hero-title" style="font-size:20px;margin-bottom:6px;">Cancel Man Night?</h2>
    <p class="hero-sub" style="margin-bottom:12px;">
      This cancels <strong>${esc(target.day_of_week)}, ${fmtShortDate(target.dinner_date)}</strong> (${esc(target.host_label)}’s week),
      shifts upcoming hosts forward 1 week so <strong>${esc(target.host_label)}</strong> picks next week,
      notifies the crew, and marks the Google Calendar event cancelled.
    </p>
    <div class="stack" style="gap:10px;">
      <input id="cancel-night-reason" class="input" type="text" maxlength="200" placeholder="Optional reason (e.g. Thanksgiving week, crew out of town)…" />
      <div class="btn-row" style="justify-content:flex-end;margin-top:4px;">
        <button class="btn btn-secondary btn-sm" data-action="close-modal">Keep night</button>
        <button id="confirm-cancel-night-btn" class="btn btn-primary btn-sm" data-action="exec-cancel-night" data-dinner-id="${target.id}">Cancel night &amp; notify</button>
      </div>
    </div>
  `);
}

function openPassSwapModal(dinnerId) {
  const b = state.bootstrap;
  const allRows = [b?.thisWeek?.dinner, ...(b?.upcoming || [])].filter(Boolean);
  const d = (dinnerId ? allRows.find((r) => Number(r.id) === Number(dinnerId)) : null) || b?.thisWeek?.dinner;
  if (!d) return;

  const rotUsers = (b?.users || []).filter((u) => u.is_rotation);
  const activeCrew = (b?.users || []).filter((u) => u.is_active !== 0 && u.slug !== d.host_slug);

  const curIdx = rotUsers.findIndex((u) => u.slug === d.host_slug);
  const nextRotUser = rotUsers.length > 1 ? rotUsers[(curIdx >= 0 ? curIdx + 1 : 0) % rotUsers.length] : null;

  const otherWeekBySlug = new Map();
  for (const w of allRows) {
    if (Number(w.id) === Number(d.id) || w.status === 'cancelled') continue;
    if (!w.host_slug || w.host_slug === d.host_slug) continue;
    if (!otherWeekBySlug.has(w.host_slug)) {
      otherWeekBySlug.set(w.host_slug, w);
    }
  }

  const swapButtons = [];
  const coveredSwapSlugs = new Set();
  for (const [slug, w] of otherWeekBySlug.entries()) {
    coveredSwapSlugs.add(slug);
    swapButtons.push(
      `<button type="button" class="btn btn-sm btn-secondary" data-action="exec-rotation" data-dinner-id="${d.id}" data-rot="swap" data-target="${esc(slug)}" data-target-dinner-id="${w.id}">Swap w/ ${esc(w.host_label)} (${fmtShortDate(w.dinner_date)})</button>`,
    );
  }
  for (const u of rotUsers) {
    if (u.slug === d.host_slug || coveredSwapSlugs.has(u.slug)) continue;
    swapButtons.push(
      `<button type="button" class="btn btn-sm btn-secondary" data-action="exec-rotation" data-dinner-id="${d.id}" data-rot="swap" data-target="${esc(u.slug)}">Swap w/ ${esc(u.name)}</button>`,
    );
  }

  openModal(`
    <h2 class="hero-title" style="font-size:20px;margin-bottom:6px;">Change host · ${fmtShortDate(d.dinner_date)}</h2>
    <p class="hero-sub" style="margin-bottom:14px;">Current host for <strong>${esc(d.day_of_week)}, ${fmtShortDate(d.dinner_date)}</strong> is <strong>${esc(d.host_label)}</strong>.</p>
    <div class="stack" style="gap:12px;">
      ${
        nextRotUser
          ? `<button type="button" class="btn btn-outline" data-action="exec-rotation" data-dinner-id="${d.id}" data-rot="pass">Pass to next in order (${esc(nextRotUser.name)})</button>`
          : ''
      }
      ${
        swapButtons.length
          ? `<div>
               <div style="font-size:12px;font-weight:700;color:var(--muted);margin-bottom:6px;">Swap turns with another week:</div>
               <div class="btn-row">${swapButtons.join('')}</div>
             </div>`
          : ''
      }
      ${
        activeCrew.length
          ? `<div>
               <div style="font-size:12px;font-weight:700;color:var(--muted);margin-bottom:6px;">Or assign host directly (this week only):</div>
               <div class="btn-row">
                 ${activeCrew.map((u) => `<button type="button" class="btn btn-sm btn-outline" data-action="exec-rotation" data-dinner-id="${d.id}" data-rot="assign" data-target="${esc(u.slug)}">${esc(u.name)}</button>`).join('')}
               </div>
             </div>`
          : ''
      }
      <div style="text-align:right;margin-top:4px;">
        <button type="button" class="btn btn-secondary btn-sm" data-action="close-modal">Cancel</button>
      </div>
    </div>
  `);
}

function renderSelloutModalBody() {
  const listEl = document.getElementById('sellout-modal-list');
  const selEl = document.getElementById('sellout-dinner-select');
  if (!listEl) return;

  const b = state.bootstrap;
  const dinners = b?.trackableDinners || [];
  const dinnerId = Number(selEl?.value || state.selloutModalDinnerId || dinners[0]?.id || 0);
  state.selloutModalDinnerId = dinnerId;

  const outMap = new Map();
  for (const row of b?.recentSellouts || []) {
    if (Number(row.dinner_id) === dinnerId) {
      outMap.set(row.user_slug, row);
    }
  }
  const weekRsvpMap = new Map();
  if (Number(b?.thisWeek?.dinner?.id) === dinnerId) {
    for (const r of b?.thisWeek?.rsvps || []) {
      weekRsvpMap.set(r.user_slug, r);
    }
  }

  const crew = (b?.users || []).filter((u) => u.is_active !== 0 || u.is_rotation || outMap.has(u.slug));
  listEl.innerHTML = crew
    .map((u) => {
      const outEntry = outMap.get(u.slug);
      const rsvpEntry = weekRsvpMap.get(u.slug);
      const isOut = Boolean(outEntry);
      const subTxt = isOut
        ? outEntry.note
          ? `Sold out · “${outEntry.note}”`
          : 'Marked sold out'
        : rsvpEntry?.status === 'in'
          ? 'RSVP’d In'
          : rsvpEntry?.status === 'late'
            ? `Running ${rsvpEntry.eta_minutes || 15}m late`
            : 'No sellout logged';
      return `
        <div class="sellout-modal-row">
          <div style="display:flex;align-items:center;gap:10px;min-width:0;">
            ${avatarHtml(u.slug, u.name)}
            <div style="min-width:0;">
              <div style="font-weight:650;font-size:14px;">${esc(u.name)}</div>
              <div style="font-size:12px;color:${isOut ? 'var(--accent)' : 'var(--muted)'};">${esc(subTxt)}</div>
            </div>
          </div>
          <button
            type="button"
            class="btn btn-sm ${isOut ? 'btn-outline' : 'btn-primary'}"
            data-action="toggle-member-sellout"
            data-dinner-id="${dinnerId}"
            data-user-slug="${esc(u.slug)}"
            data-next-status="${isOut ? 'clear' : 'out'}"
          >${isOut ? 'Undo' : 'Mark sellout'}</button>
        </div>
      `;
    })
    .join('');
}

function openSelloutModal(dinnerId = null) {
  const b = state.bootstrap;
  const dinners = b?.trackableDinners || [];
  if (!dinners.length) {
    toast('No active or recent weeks to log sellouts yet');
    return;
  }
  const targetId =
    Number(dinnerId) && dinners.some((d) => Number(d.id) === Number(dinnerId))
      ? Number(dinnerId)
      : Number(b?.thisWeek?.dinner?.id || dinners[0].id);
  state.selloutModalDinnerId = targetId;

  openModal(`
    <h2 class="hero-title" style="font-size:20px;margin-bottom:6px;">Log or Edit Sellouts</h2>
    <p class="hero-sub" style="margin-bottom:12px;font-size:13px;">Tracked forward from Nov 2026 — whoever misses the most dinners wears the Crown of Shame.</p>
    <div class="stack" style="gap:10px;">
      <div>
        <div style="font-size:12px;font-weight:700;color:var(--muted);margin-bottom:4px;">Which week?</div>
        <select id="sellout-dinner-select" class="select" style="width:100%;">
          ${dinners
            .map((d) => {
              const label = `${fmtShortDate(d.dinner_date)} · ${d.host_label}’s week${d.restaurant_name ? ` (${d.restaurant_name})` : ''}${d.status !== 'completed' ? ' · Current' : ''}`;
              return `<option value="${d.id}" ${Number(d.id) === targetId ? 'selected' : ''}>${esc(label)}</option>`;
            })
            .join('')}
        </select>
      </div>
      <div>
        <div style="font-size:12px;font-weight:700;color:var(--muted);margin-bottom:4px;">Excuse / note (optional)</div>
        <input id="sellout-note-input" class="input" style="width:100%;" maxlength="140" placeholder="e.g. work trip, kids soccer, bailed last minute…" />
      </div>
      <div id="sellout-modal-list" class="stack" style="gap:8px;max-height:300px;overflow-y:auto;"></div>
      <div class="btn-row" style="justify-content:flex-end;margin-top:4px;">
        <button type="button" class="btn btn-secondary btn-sm" data-action="close-modal">Done</button>
      </div>
    </div>
  `);
  renderSelloutModalBody();
}

function renderCrewRsvpModalBody() {
  const listEl = document.getElementById('crew-rsvp-modal-list');
  if (!listEl) return;

  const b = state.bootstrap;
  const tw = b?.thisWeek;
  const dinnerId = Number(state.crewRsvpModalDinnerId || tw?.dinner?.id || 0);
  state.crewRsvpModalDinnerId = dinnerId;

  const rsvpMap = new Map();
  if (Number(tw?.dinner?.id) === dinnerId) {
    for (const r of tw?.rsvps || []) {
      rsvpMap.set(r.user_slug, r);
    }
  }

  const meSlug = b?.user?.slug;
  const focusSlug = state.crewRsvpFocusSlug;
  const crew = (b?.users || []).filter((u) => u.is_active !== 0);

  listEl.innerHTML = crew
    .map((u) => {
      const r = rsvpMap.get(u.slug);
      const status = r?.status || null;
      const recorderName =
        r?.recorded_by && r.recorded_by !== u.slug
          ? r.recorded_by_name || (b?.users || []).find((x) => x.slug === r.recorded_by)?.name || r.recorded_by
          : null;
      const statusLabel =
        status === 'in'
          ? `In${r.extra_guests > 0 ? ` (+${r.extra_guests})` : ''}`
          : status === 'late'
            ? `Running ${r.eta_minutes || 15}m late${r.extra_guests > 0 ? ` (+${r.extra_guests})` : ''}`
            : status === 'out'
              ? r.note
                ? `Sold out · “${r.note}”`
                : 'Sold out'
              : 'No RSVP yet';
      const subParts = [statusLabel];
      if (recorderName) subParts.push(`by ${recorderName}`);
      const statusColor =
        status === 'in' ? '#16a34a' : status === 'late' ? '#d97706' : status === 'out' ? 'var(--accent)' : 'var(--muted)';
      const isFocused = Boolean(focusSlug && u.slug === focusSlug);

      return `
        <div class="crew-rsvp-row${isFocused ? ' is-focused' : ''}" data-user-slug="${esc(u.slug)}">
          <div style="display:flex;align-items:center;gap:10px;min-width:0;flex:1;">
            ${avatarHtml(u.slug, u.name)}
            <div style="min-width:0;">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <span style="font-weight:650;font-size:14px;">${esc(u.name)}</span>
                ${u.slug === meSlug ? '<span class="badge badge-muted" style="padding:1px 6px;font-size:10px;">You</span>' : ''}
              </div>
              <div style="font-size:12px;color:${statusColor};word-break:break-word;">${esc(subParts.join(' · '))}</div>
            </div>
          </div>
          <div class="crew-rsvp-actions">
            <button type="button" class="btn btn-sm ${status === 'in' ? 'btn-primary' : 'btn-outline'}" data-action="proxy-rsvp" data-dinner-id="${dinnerId}" data-user-slug="${esc(u.slug)}" data-status="in">In</button>
            <button type="button" class="btn btn-sm ${status === 'late' ? 'btn-primary' : 'btn-outline'}" data-action="proxy-rsvp" data-dinner-id="${dinnerId}" data-user-slug="${esc(u.slug)}" data-status="late">Late</button>
            <button type="button" class="btn btn-sm ${status === 'out' ? 'btn-primary' : 'btn-outline'}" data-action="proxy-rsvp" data-dinner-id="${dinnerId}" data-user-slug="${esc(u.slug)}" data-status="out">Out</button>
            ${r ? `<button type="button" class="btn btn-sm btn-outline" data-action="proxy-rsvp" data-dinner-id="${dinnerId}" data-user-slug="${esc(u.slug)}" data-status="clear" title="Clear RSVP" aria-label="Clear RSVP for ${esc(u.name)}">✕</button>` : ''}
          </div>
        </div>
      `;
    })
    .join('');

  if (focusSlug) {
    const focusedEl = listEl.querySelector('.crew-rsvp-row.is-focused');
    focusedEl?.scrollIntoView?.({ block: 'nearest' });
  }
}

function openCrewRsvpModal(dinnerId = null, focusSlug = null) {
  const b = state.bootstrap;
  const d = b?.thisWeek?.dinner;
  const targetId = Number(dinnerId || d?.id || 0);
  if (!targetId) {
    toast('No active week found');
    return;
  }
  state.crewRsvpModalDinnerId = targetId;
  state.crewRsvpFocusSlug = focusSlug || null;

  openModal(`
    <h2 class="hero-title" style="font-size:20px;margin-bottom:6px;">Crew RSVPs</h2>
    <p class="hero-sub" style="margin-bottom:12px;font-size:13px;">${d ? `${fmtShortDate(d.dinner_date)} · ${esc(d.host_label)}’s week — ` : ''}Tap In, Late, Out, or ✕ for yourself or another crew member.</p>
    <div class="stack" style="gap:10px;">
      <div>
        <div style="font-size:12px;font-weight:700;color:var(--muted);margin-bottom:4px;">Note / excuse (optional, applies to next update)</div>
        <input id="crew-rsvp-note-input" class="input" style="width:100%;" maxlength="140" placeholder="e.g. riding with Eric, out of town…" />
      </div>
      <div id="crew-rsvp-modal-list" class="stack" style="gap:8px;max-height:340px;overflow-y:auto;"></div>
      <div class="btn-row" style="justify-content:flex-end;margin-top:4px;">
        <button type="button" class="btn btn-secondary btn-sm" data-action="close-modal">Done</button>
      </div>
    </div>
  `);
  renderCrewRsvpModalBody();
}

function openNewPlaceModal() {
  openModal(`
    <h2 class="hero-title" style="font-size:20px;margin-bottom:10px;">Add new restaurant</h2>
    <div class="stack" style="gap:10px;">
      <input id="np-name" class="input" placeholder="Restaurant name" />
      <input id="np-addr" class="input" placeholder="Street address, Wichita, KS" />
      <input id="np-city" class="input" placeholder="City (default Wichita)" value="Wichita" />
      <div class="btn-row" style="justify-content:flex-end;">
        <button class="btn btn-secondary btn-sm" data-action="close-modal">Cancel</button>
        <button class="btn btn-primary btn-sm" data-action="create-place">Save place</button>
      </div>
    </div>
  `);
}

function collectSelectableDinners(preferredDinnerId = null, extraDinners = []) {
  const b = state.bootstrap;
  const seen = new Set();
  const options = [];
  const addOpt = (d, tag = '') => {
    if (!d || !d.id || seen.has(Number(d.id))) return;
    seen.add(Number(d.id));
    const placePart = d.restaurant_name || (d.raw_location ? String(d.raw_location).split(',')[0] : '');
    const prefix = tag ? `${tag} · ` : '';
    const placeTxt = placePart ? ` · ${placePart}` : '';
    options.push({
      id: Number(d.id),
      label: `${prefix}${fmtShortDate(d.dinner_date)} (${d.host_label}'s week${placeTxt})`,
    });
  };

  for (const d of extraDinners || []) {
    addOpt(d);
  }
  if (b?.thisWeek?.dinner) {
    const tw = b.thisWeek;
    addOpt(
      { ...tw.dinner, restaurant_name: tw.place?.name || tw.dinner.restaurant_name },
      'This week',
    );
  }
  for (const d of b?.recentDinners || []) {
    addOpt(d);
  }
  if (preferredDinnerId && !seen.has(Number(preferredDinnerId))) {
    const fromHist = (state.history || []).find((h) => Number(h.id) === Number(preferredDinnerId));
    if (fromHist) {
      addOpt(fromHist);
    } else {
      addOpt({ id: Number(preferredDinnerId), dinner_date: '', host_label: 'Man Night' });
    }
  }
  return options;
}

function renderPhotoPreviewBox(previewElId, prepared) {
  const el = document.getElementById(previewElId);
  if (!el) return;
  if (!prepared) {
    el.innerHTML = `
      <div style="font-size:24px;">📷</div>
      <div style="font-weight:700;font-size:14px;">Choose or take a meal photo</div>
      <div style="font-size:12px;color:var(--muted);">JPEG, PNG, WebP, or GIF · automatically resized for fast upload</div>
    `;
    return;
  }
  const kb = Math.max(1, Math.round((prepared.byteSize || 0) / 1024));
  const dims = prepared.width && prepared.height ? `${prepared.width}×${prepared.height} · ` : '';
  el.innerHTML = `
    <div class="meal-photo-preview">
      <img src="${esc(prepared.dataUrl)}" alt="Selected meal preview" />
      <div style="font-size:12px;color:var(--muted);">✓ ${esc(prepared.fileName)} (${dims}${kb} KB) · Tap to change</div>
    </div>
  `;
}

function openMealPhotoModal(dinnerId = null, opts = {}) {
  const b = state.bootstrap;
  state.pendingPhotoUpload = null;
  state.photoUploadExtraDinners = opts.extraDinners || [];
  const defaultId = Number(dinnerId || b?.recentDinners?.[0]?.id || b?.thisWeek?.dinner?.id || 0);
  const dinnerOptions = collectSelectableDinners(defaultId, state.photoUploadExtraDinners);
  if (!dinnerOptions.length) {
    toast('No dinners available to attach a photo to');
    return;
  }

  openModal(`
    <h2 class="hero-title" style="font-size:20px;margin-bottom:4px;">📷 Post meal picture</h2>
    <p class="hero-sub" style="margin-bottom:12px;font-size:13px;">${opts.placeName ? `For <strong>${esc(opts.placeName)}</strong> — visible on this dinner and its restaurant page.` : 'Visible on this dinner’s card, review sheet, and restaurant page.'}</p>
    <div class="stack" style="gap:10px;">
      <div>
        <div style="font-size:12px;font-weight:700;color:var(--muted);margin-bottom:4px;">Dinner</div>
        <select id="photo-dinner-select" class="select" style="width:100%;">
          ${dinnerOptions
            .map((opt) => `<option value="${opt.id}" ${opt.id === defaultId ? 'selected' : ''}>${esc(opt.label)}</option>`)
            .join('')}
        </select>
      </div>
      <div>
        <input id="photo-file-input" class="sr-only-file" type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/*" />
        <label for="photo-file-input" id="photo-preview-wrap" class="meal-photo-dropzone"></label>
      </div>
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
        <input id="photo-appetizer-input" class="input" maxlength="140" style="flex:1;min-width:140px;" placeholder="Appetizer (optional, e.g. Queso)" value="${esc(opts.prefillAppetizer || '')}" />
        <input id="photo-dish-input" class="input" maxlength="140" style="flex:1;min-width:140px;" placeholder="Entrée / dish (optional, e.g. Tacos)" value="${esc(opts.prefillDish || '')}" />
      </div>
      <input id="photo-caption-input" class="input" maxlength="300" placeholder="Caption / note (optional)" />
      <div class="btn-row" style="justify-content:flex-end;margin-top:4px;">
        <button type="button" class="btn btn-secondary btn-sm" data-action="close-modal">Cancel</button>
        <button type="button" id="photo-submit-btn" class="btn btn-primary btn-sm" data-action="submit-meal-photo" disabled>Post photo</button>
      </div>
    </div>
  `);
  renderPhotoPreviewBox('photo-preview-wrap', null);
}

function openPhotoLightboxModal(photoId, galleryIds = [], returnDinnerModalId = null) {
  const photo = state.photosById[Number(photoId)];
  if (!photo) {
    toast('Photo details unavailable');
    return;
  }
  const ids = galleryIds.length ? galleryIds : [Number(photo.id)];
  const idx = Math.max(0, ids.indexOf(Number(photo.id)));
  const prevId = idx > 0 ? ids[idx - 1] : null;
  const nextId = idx >= 0 && idx < ids.length - 1 ? ids[idx + 1] : null;
  const idsCsv = ids.join(',');
  const who = photo.user_name || photo.user_slug;
  const me = state.bootstrap?.user;
  const isOwner = Boolean(me && me.slug === photo.user_slug);
  const isConfirming = Number(state.lightboxConfirmDeleteId) === Number(photo.id);
  const dateStr = photo.dinner_date ? fmtDate(photo.dinner_date) : fmtDate(String(photo.created_at || '').slice(0, 10));
  const titleTxt = photo.dish || photo.restaurant_name || `${who}'s meal photo`;
  const returnVal = returnDinnerModalId ? Number(returnDinnerModalId) : '';

  const deleteHtml = isOwner
    ? isConfirming
      ? `<div class="btn-row">
           <button type="button" class="btn btn-primary btn-sm" data-action="confirm-delete-photo" data-photo-id="${photo.id}" data-gallery-ids="${esc(idsCsv)}" data-return-dinner="${returnVal}">Confirm delete</button>
           <button type="button" class="btn btn-secondary btn-sm" data-action="cancel-delete-photo" data-photo-id="${photo.id}" data-gallery-ids="${esc(idsCsv)}" data-return-dinner="${returnVal}">Keep</button>
         </div>`
      : `<button type="button" class="btn btn-outline btn-sm" data-action="arm-delete-photo" data-photo-id="${photo.id}" data-gallery-ids="${esc(idsCsv)}" data-return-dinner="${returnVal}">Delete photo</button>`
    : '';

  const navHtml =
    ids.length > 1
      ? `<div class="meal-lightbox-nav">
           <button type="button" class="btn btn-outline btn-sm" ${prevId ? `data-action="view-meal-photo" data-photo-id="${prevId}" data-gallery-ids="${esc(idsCsv)}" data-return-dinner="${returnVal}"` : 'disabled'}>← Prev</button>
           <span class="tabular" style="font-size:12px;color:var(--muted);">${idx + 1} of ${ids.length}</span>
           <button type="button" class="btn btn-outline btn-sm" ${nextId ? `data-action="view-meal-photo" data-photo-id="${nextId}" data-gallery-ids="${esc(idsCsv)}" data-return-dinner="${returnVal}"` : 'disabled'}>Next →</button>
         </div>`
      : '';

  openModal(`
    <div class="meal-lightbox">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
        <div style="display:flex;align-items:center;gap:8px;min-width:0;">
          ${avatarHtml(photo.user_slug, who, 'sm')}
          <div style="min-width:0;">
            <div style="font-weight:700;font-size:14px;">${esc(who)}</div>
            <div style="font-size:12px;color:var(--muted);">${esc(dateStr)}${photo.restaurant_name ? ` · ${esc(photo.restaurant_name)}` : ''}</div>
          </div>
        </div>
        ${returnVal ? `<button type="button" class="btn btn-outline btn-sm" data-action="back-to-dinner-modal" data-dinner-id="${returnVal}">← Dinner</button>` : ''}
      </div>
      <div class="meal-lightbox-img-wrap">
        <img class="meal-lightbox-img" src="${esc(photo.image_url)}" alt="${esc(titleTxt)}" />
      </div>
      ${
        photo.appetizer || photo.dish
          ? `<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
               ${photo.appetizer ? `<div style="font-weight:750;font-size:15px;color:var(--ink);">🥟 ${esc(photo.appetizer)}</div>` : ''}
               ${photo.dish ? `<div style="font-weight:750;font-size:16px;">🍽️ ${esc(photo.dish)}</div>` : ''}
             </div>`
          : ''
      }
      ${photo.caption ? `<div style="font-size:13px;color:var(--ink);line-height:1.45;">${esc(photo.caption)}</div>` : ''}
      ${navHtml}
      <div class="btn-row" style="justify-content:space-between;margin-top:4px;">
        <div>${deleteHtml}</div>
        <button type="button" class="btn btn-secondary btn-sm" data-action="close-modal">Close</button>
      </div>
    </div>
  `);
}

async function openReviewModal(dinnerId) {
  state.pendingModalPhoto = null;
  openModal(`<div style="padding:12px 0;font-size:14px;color:var(--muted);">Loading dinner details…</div>`);
  try {
    const data = await api(`/api/dinners/${dinnerId}/reviews`);
    const d = data.dinner;
    const reviews = data.reviews || [];
    const photos = data.photos || [];
    const me = state.bootstrap?.user;
    const myReview = reviews.find((r) => r.user_slug === me?.slug);
    state.modalRatingScore = myReview ? Number(myReview.score) : 5;
    const title = d.restaurant_name || d.raw_location?.split(',')[0] || 'Dinner review';
    const photosHtml = `
      <div style="margin-bottom:14px;">
        <div class="card-kicker" style="margin-bottom:6px;">
          <span>Meal photos (${photos.length})</span>
        </div>
        ${photos.length ? renderPhotoGallery(photos, { returnDinnerId: dinnerId }) : `<p class="hero-sub" style="margin:0 0 8px;font-size:12px;">No meal photos posted for this night yet.</p>`}
        <div style="margin-top:8px;">
          <input id="modal-photo-input" class="sr-only-file" type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/*" />
          <label for="modal-photo-input" id="modal-photo-preview" class="meal-photo-dropzone" style="padding:10px 12px;"></label>
          <div id="modal-photo-extra" class="stack hidden" style="margin-top:8px;gap:8px;">
            <input id="modal-photo-caption" class="input" maxlength="300" placeholder="Photo caption (optional)" style="width:100%;" />
            <div style="display:flex;justify-content:flex-end;">
              <button type="button" class="btn btn-outline btn-sm" data-action="upload-modal-photo" data-dinner-id="${dinnerId}">Upload photo now</button>
            </div>
          </div>
        </div>
      </div>
    `;
    const reviewsHtml = reviews.length
      ? `<div style="margin-bottom:12px;">
           <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:var(--muted);margin-bottom:6px;">Crew reviews (${reviews.length})</div>
           <div class="review-list">${reviews.map((r) => renderReviewItem(r, false)).join('')}</div>
         </div>`
      : `<p class="hero-sub" style="margin-bottom:12px;font-size:13px;">No crew reviews for this night yet — be the first.</p>`;

    openModal(`
      <h2 class="hero-title" style="font-size:20px;margin-bottom:4px;">${esc(title)}</h2>
      <p class="hero-sub" style="margin-bottom:12px;">${esc(d.day_of_week || 'Tuesday')}, ${fmtDate(d.dinner_date)} · Hosted by ${esc(d.host_label)}${d.dinner_avg_price != null ? ` · <span class="badge badge-price tabular" style="margin-left:4px;">💵 ${fmtPrice(d.dinner_avg_price)} avg</span>` : ''}</p>
      ${photosHtml}
      ${reviewsHtml}
      <div style="border-top:1px solid var(--line);padding-top:12px;">
        <div style="font-size:12px;font-weight:700;color:var(--muted);margin-bottom:6px;">${myReview ? 'Your review' : 'Add your review'}</div>
        <div id="modal-review-stars" class="star-row" style="margin-bottom:10px;">
          ${[1, 2, 3, 4, 5].map((n) => `<button type="button" class="star-btn ${state.modalRatingScore >= n ? 'on' : ''}" data-action="set-modal-star" data-score="${n}">★</button>`).join('')}
        </div>
        <div class="stack" style="gap:8px;">
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            <input id="modal-rate-appetizer" class="input" style="flex:1;min-width:140px;" placeholder="Appetizer (optional, e.g. Queso)" value="${esc(myReview?.appetizer || '')}" />
            <input id="modal-rate-dish" class="input" style="flex:1;min-width:140px;" placeholder="Standout dish / entrée (optional)" value="${esc(myReview?.dish || '')}" />
            <input id="modal-rate-price" class="input" type="text" inputmode="decimal" style="width:125px;" placeholder="Price (e.g. 24.50)" value="${myReview?.price != null ? esc(String(myReview.price)) : ''}" />
          </div>
          <textarea id="modal-rate-comment" class="textarea" style="min-height:72px;" placeholder="Review note — food, vibe, would go back? (optional)">${esc(myReview?.comment || '')}</textarea>
        </div>
        <div class="btn-row" style="justify-content:flex-end;margin-top:12px;">
          <button class="btn btn-secondary btn-sm" data-action="close-modal">Cancel</button>
          <button class="btn btn-primary btn-sm" data-action="submit-modal-rate" data-dinner-id="${dinnerId}">${myReview ? 'Update review' : 'Save review'}</button>
        </div>
      </div>
    `);
    renderPhotoPreviewBox('modal-photo-preview', null);
  } catch (err) {
    closeModal();
    toast(err.message || 'Could not load dinner details');
  }
}

function closeUserMenu() {
  const menu = document.getElementById('user-menu');
  const pill = document.getElementById('user-pill');
  if (menu) menu.classList.add('hidden');
  if (pill) pill.setAttribute('aria-expanded', 'false');
}

function toggleUserMenu() {
  const menu = document.getElementById('user-menu');
  const pill = document.getElementById('user-pill');
  if (!menu) return;
  const open = menu.classList.toggle('hidden') === false;
  if (pill) pill.setAttribute('aria-expanded', open ? 'true' : 'false');
}

function openSettingsModal(feedbackHtml = '') {
  const me = state.bootstrap?.user || {};
  const perm = 'Notification' in window ? Notification.permission : 'unsupported';
  const todayIso = getTodayCentralIso();
  const autoSeasonMeta = getSeasonThemeMeta(resolveAutoSeasonTheme(todayIso));
  const activeSeasonId = resolveEffectiveSeasonTheme(state.seasonTheme, todayIso);
  const activeSeasonMeta = getSeasonThemeMeta(activeSeasonId);
  const seasonBadgeText =
    state.seasonTheme === 'auto'
      ? `Auto · ${activeSeasonMeta.emoji} ${activeSeasonMeta.name}`
      : `${activeSeasonMeta.emoji} ${activeSeasonMeta.name}`;
  const seasonalCardsHtml = SEASON_THEMES.filter((t) => t.id !== 'classic')
    .map((t) => {
      const selected = state.seasonTheme === t.id;
      const dots = t.swatches
        .map((c) => `<span class="season-swatch-dot" style="background:${esc(c)};"></span>`)
        .join('');
      return `
        <button type="button" class="season-theme-card ${selected ? 'active' : ''}" data-action="set-season-theme" data-season="${esc(t.id)}" aria-pressed="${selected ? 'true' : 'false'}">
          <div class="season-card-head">
            <span class="season-card-title">${esc(t.emoji)} ${esc(t.name)}</span>
            <span class="season-swatches" aria-hidden="true">${dots}</span>
          </div>
          <div class="season-card-meta">${esc(t.subtitle)} · ${esc(t.windowLabel)}</div>
        </button>
      `;
    })
    .join('');

  openModal(`
    <h2 class="hero-title" style="font-size:20px;margin-bottom:4px;">Settings</h2>
    <p class="hero-sub" style="margin-bottom:14px;">Signed in as <strong>${esc(me.name || '')}</strong> (${esc(me.email || '')})</p>

    <div class="settings-block">
      <div class="settings-block-title">
        <span>Appearance · Light / Dark Mode</span>
        <span class="badge badge-muted">${esc(resolveEffectiveTheme(state.theme))}</span>
      </div>
      <div class="theme-switch-group">
        <button type="button" class="theme-switch-btn ${state.theme === 'light' ? 'active' : ''}" data-action="set-theme" data-theme="light">☀️ Light</button>
        <button type="button" class="theme-switch-btn ${state.theme === 'dark' ? 'active' : ''}" data-action="set-theme" data-theme="dark">🌙 Dark</button>
        <button type="button" class="theme-switch-btn ${state.theme === 'system' ? 'active' : ''}" data-action="set-theme" data-theme="system">💻 Auto</button>
      </div>
    </div>

    <div class="settings-block">
      <div class="settings-block-title">
        <span>Seasonal Theme</span>
        <span class="badge badge-red">${esc(seasonBadgeText)}</span>
      </div>
      <div class="season-theme-quick">
        <button type="button" class="theme-switch-btn ${state.seasonTheme === 'auto' ? 'active' : ''}" data-action="set-season-theme" data-season="auto" aria-pressed="${state.seasonTheme === 'auto' ? 'true' : 'false'}">
          ✨ Auto <span class="season-quick-sub">(${esc(autoSeasonMeta.emoji)} ${esc(autoSeasonMeta.name)})</span>
        </button>
        <button type="button" class="theme-switch-btn ${state.seasonTheme === 'classic' ? 'active' : ''}" data-action="set-season-theme" data-season="classic" aria-pressed="${state.seasonTheme === 'classic' ? 'true' : 'false'}">
          🍽️ Classic <span class="season-quick-sub">(Default)</span>
        </button>
      </div>
      <div class="season-theme-grid">
        ${seasonalCardsHtml}
      </div>
    </div>

    <div class="settings-block">
      <div class="settings-block-title">
        <span>Test &amp; Push Notifications</span>
        <span class="badge ${me.push_enabled ? 'badge-ok' : 'badge-muted'}">${me.push_enabled ? 'Push active' : 'Not enabled'}</span>
      </div>
      <p style="font-size:12px;color:var(--muted);margin:0 0 10px;">
        Permission: <strong>${esc(perm)}</strong>. Test sending an alert to your subscribed devices (and preview locally if allowed).
      </p>
      <div class="btn-row" style="margin-bottom:10px;">
        <button class="btn btn-primary btn-sm" data-action="test-push">Send test notification</button>
        <button class="btn btn-outline btn-sm" data-action="enable-push">${me.push_enabled ? 'Re-sync push' : 'Enable push'}</button>
      </div>
      <div id="settings-push-feedback">${feedbackHtml}</div>
      <label style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-top:1px solid var(--line);font-size:13px;">
        <span>Sunday night vote open</span>
        <input type="checkbox" data-pref="notify_night_vote" ${me.notify_night_vote ? 'checked' : ''} />
      </label>
      <label style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-top:1px solid var(--line);font-size:13px;">
        <span>Place locked / Noon rule alert</span>
        <input type="checkbox" data-pref="notify_place" ${me.notify_place ? 'checked' : ''} />
      </label>
      <label style="display:flex;justify-content:space-between;align-items:center;padding:8px 0;border-top:1px solid var(--line);font-size:13px;">
        <span>30-min &amp; 5-min dinner reminders</span>
        <input type="checkbox" data-pref="notify_reminder" ${me.notify_reminder ? 'checked' : ''} />
      </label>
    </div>

    <div class="btn-row" style="justify-content:space-between;margin-top:12px;">
      <div class="btn-row">
        <button class="btn btn-outline btn-sm" data-action="open-install-guide">Install App Guide</button>
        <button class="btn btn-outline btn-sm" data-action="open-walkthrough">How it works</button>
        <button class="btn btn-outline btn-sm" data-action="open-whats-new">What’s new</button>
      </div>
      <button class="btn btn-secondary btn-sm" data-action="close-modal">Done</button>
    </div>
  `);
}

async function runTestNotification() {
  const res = await api('/api/push/test', { method: 'POST', body: '{}' });
  let localShown = false;
  if ('Notification' in window && Notification.permission === 'granted') {
    try {
      const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.ready : null;
      if (reg?.showNotification) {
        await reg.showNotification('Man Night test notification', {
          body: 'Notifications are working! Dinner reminders open Google Maps directions.',
          icon: '/icons/icon-192.png',
          badge: '/icons/icon-192.png',
          tag: 'man-night-test-local',
        });
        localShown = true;
      }
    } catch {
      // Ignore if local SW preview is blocked in current context
    }
  }

  let msg = '';
  if (res.sent > 0) {
    msg = `Sent Web Push test alert to ${res.sent} subscribed device(s).`;
    toast('Test notification sent!');
  } else if (localShown) {
    msg = 'Preview notification displayed locally! Tap "Enable push" to register for background Web Push alerts.';
    toast('Local test notification displayed!');
  } else {
    msg = 'No active push subscription yet. Tap "Enable push" first (on iPhone, install via Safari Add to Home Screen first).';
    toast('No active subscription yet.');
  }

  const fb = document.getElementById('settings-push-feedback');
  if (fb) {
    fb.innerHTML = `<div class="badge ${res.sent > 0 || localShown ? 'badge-ok' : 'badge-muted'}" style="padding:8px 10px;border-radius:10px;width:100%;margin-bottom:8px;white-space:normal;line-height:1.35;">${esc(msg)}</div>`;
  }
}

// Event delegation
document.addEventListener('click', async (e) => {
  if (!e.target.closest('#user-menu-wrap')) {
    closeUserMenu();
  }

  if (e.target.closest('#user-pill')) {
    toggleUserMenu();
    return;
  }

  const tabBtn = e.target.closest('[data-tab]');
  if (tabBtn) {
    setTab(tabBtn.dataset.tab);
    return;
  }

  if (e.target.id === 'modal-backdrop') {
    closeModal();
    return;
  }

  if (e.target.id === 'btn-install-top') {
    openInstallGuideModal();
    return;
  }
  if (e.target.closest('#btn-whats-new')) {
    openWhatsNewModal({ auto: false });
    return;
  }
  if (e.target.id === 'btn-help') {
    showWalkthrough(0);
    return;
  }
  if (e.target.id === 'btn-report-top') {
    openReportIssueModal();
    return;
  }

  const actEl = e.target.closest('[data-action]');
  if (!actEl) return;
  const action = actEl.dataset.action;

  try {
    if (action === 'close-modal') {
      closeModal();
    } else if (action === 'open-whats-new') {
      closeUserMenu();
      openWhatsNewModal({ auto: false });
    } else if (action === 'whats-new-show-all') {
      state.whatsNewShowAll = true;
      renderWhatsNewModalContent();
    } else if (action === 'whats-new-close') {
      closeModal();
    } else if (action === 'whats-new-report') {
      closeModal();
      openReportIssueModal();
    } else if (action === 'open-settings') {
      closeUserMenu();
      openSettingsModal();
    } else if (action === 'set-theme') {
      applyTheme(actEl.dataset.theme);
      toast(`Theme set to ${actEl.dataset.theme}`);
      if (document.getElementById('settings-push-feedback')) {
        openSettingsModal(document.getElementById('settings-push-feedback').innerHTML);
      } else {
        render();
      }
    } else if (action === 'set-season-theme') {
      const nextSeason = actEl.dataset.season;
      applySeasonTheme(nextSeason);
      const effMeta = getSeasonThemeMeta(resolveEffectiveSeasonTheme(state.seasonTheme, getTodayCentralIso()));
      toast(
        state.seasonTheme === 'auto'
          ? `Seasonal theme set to Auto (${effMeta.emoji} ${effMeta.name})`
          : `Seasonal theme set to ${effMeta.emoji} ${effMeta.name}`,
      );
      if (document.getElementById('settings-push-feedback')) {
        openSettingsModal(document.getElementById('settings-push-feedback').innerHTML);
      } else {
        render();
      }
    } else if (action === 'open-install-guide') {
      openInstallGuideModal();
    } else if (action === 'dismiss-install-banner') {
      state.installBannerDismissed = true;
      localStorage.setItem('mn_install_dismissed', '1');
      render();
    } else if (action === 'trigger-native-install') {
      if (!state.deferredInstallPrompt) {
        openInstallGuideModal();
        return;
      }
      state.deferredInstallPrompt.prompt();
      const choice = await state.deferredInstallPrompt.userChoice;
      state.deferredInstallPrompt = null;
      if (choice?.outcome === 'accepted') {
        toast('Man Night added to Home Screen!');
        closeModal();
      }
      render();
    } else if (action === 'goto-tab') {
      setTab(actEl.dataset.target);
    } else if (action === 'vote-night') {
      const payload = {
        dinnerId: state.bootstrap.thisWeek.dinner.id,
        choice: actEl.dataset.choice,
      };
      if (state.nightReasonDraft !== null) {
        payload.reason = state.nightReasonDraft;
      }
      const res = await api('/api/week/vote-night', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      state.nightReasonDraft = null;
      state.focusNightReason = !res.reason;
      const choiceLabel = actEl.dataset.choice === 'both' ? 'either day (can do both)' : actEl.dataset.choice;
      toast(`Voted for ${choiceLabel}`);
      await refreshBootstrap();
    } else if (action === 'save-night-reason') {
      const tw = state.bootstrap?.thisWeek;
      const myVote = tw?.nightVotes?.find((v) => v.user_slug === state.bootstrap?.user?.slug);
      if (!tw?.dinner || !myVote) return toast('Vote for a night first');
      const inputEl = document.getElementById('night-vote-reason');
      const reasonVal = inputEl ? inputEl.value : (state.nightReasonDraft || '');
      await api('/api/week/vote-night', {
        method: 'POST',
        body: JSON.stringify({
          dinnerId: tw.dinner.id,
          choice: myVote.choice,
          reason: reasonVal,
        }),
      });
      state.nightReasonDraft = null;
      toast(reasonVal.trim() ? 'Vote reason saved!' : 'Reason cleared');
      await refreshBootstrap();
    } else if (action === 'clear-night-reason') {
      const tw = state.bootstrap?.thisWeek;
      const myVote = tw?.nightVotes?.find((v) => v.user_slug === state.bootstrap?.user?.slug);
      if (!tw?.dinner || !myVote) return;
      await api('/api/week/vote-night', {
        method: 'POST',
        body: JSON.stringify({
          dinnerId: tw.dinner.id,
          choice: myVote.choice,
          reason: '',
        }),
      });
      state.nightReasonDraft = null;
      toast('Reason cleared');
      await refreshBootstrap();
    } else if (action === 'toggle-history-votes') {
      const dinnerId = Number(actEl.dataset.dinnerId);
      if (state.expandedHistoryVoteIds[dinnerId]) {
        delete state.expandedHistoryVoteIds[dinnerId];
      } else {
        state.expandedHistoryVoteIds[dinnerId] = true;
      }
      render();
    } else if (action === 'vote-noon') {
      await api('/api/week/vote-noon', {
        method: 'POST',
        body: JSON.stringify({
          dinnerId: state.bootstrap.thisWeek.dinner.id,
          restaurantId: Number(actEl.dataset.placeId),
        }),
      });
      toast('Noon vote saved');
      await refreshBootstrap();
    } else if (action === 'rsvp') {
      const payload = {
        dinnerId: state.bootstrap.thisWeek.dinner.id,
        status: actEl.dataset.status,
        etaMinutes: actEl.dataset.status === 'late' ? 15 : null,
      };
      if (actEl.dataset.status === 'out' && state.rsvpExcuseDraft !== null) {
        payload.note = state.rsvpExcuseDraft;
      }
      if (actEl.dataset.status !== 'out' && state.extraGuestNamesDraft !== null) {
        payload.extraGuestNames = state.extraGuestNamesDraft;
      }
      await api('/api/week/rsvp', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      state.rsvpExcuseDraft = null;
      if (actEl.dataset.status === 'out') {
        state.extraGuestNamesDraft = null;
      }
      toast(actEl.dataset.status === 'out' ? 'Marked sold out for this week' : 'RSVP updated');
      await refreshBootstrap();
    } else if (action === 'set-extra-guests') {
      const tw = state.bootstrap?.thisWeek;
      const me = state.bootstrap?.user;
      if (!tw?.dinner || !me) return;
      const myRsvpRow = (tw.rsvps || []).find((r) => r.user_slug === me.slug);
      if (myRsvpRow?.status === 'out') return;
      const curExtra = myRsvpRow ? Math.max(0, Number(myRsvpRow.extra_guests) || 0) : 0;
      const explicitVal = actEl.dataset.value !== undefined ? Number(actEl.dataset.value) : null;
      const delta = actEl.dataset.delta !== undefined ? Number(actEl.dataset.delta) : 0;
      const nextExtra = Math.max(
        0,
        Math.min(20, explicitVal !== null && Number.isFinite(explicitVal) ? explicitVal : curExtra + delta),
      );
      if (myRsvpRow && nextExtra === curExtra) return;
      const targetStatus = myRsvpRow?.status === 'late' ? 'late' : 'in';
      const namesInput = document.getElementById('rsvp-extra-names');
      const draftNames = namesInput ? namesInput.value : state.extraGuestNamesDraft;
      const payload = {
        dinnerId: tw.dinner.id,
        status: targetStatus,
        extraGuests: nextExtra,
      };
      if (nextExtra === 0) {
        payload.extraGuestNames = '';
      } else if (draftNames !== null && draftNames !== undefined) {
        payload.extraGuestNames = draftNames;
      }
      if (targetStatus === 'late') {
        payload.etaMinutes = myRsvpRow?.eta_minutes || 15;
      }
      await api('/api/week/rsvp', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (nextExtra === 0) {
        state.extraGuestNamesDraft = null;
      }
      toast(nextExtra > 0 ? `Updated extra people: +${nextExtra}` : 'Cleared extra people');
      await refreshBootstrap();
    } else if (action === 'save-extra-names') {
      const tw = state.bootstrap?.thisWeek;
      const me = state.bootstrap?.user;
      if (!tw?.dinner || !me) return;
      const myRsvpRow = (tw.rsvps || []).find((r) => r.user_slug === me.slug);
      if (myRsvpRow?.status === 'out') return;
      const curExtra = myRsvpRow ? Math.max(0, Number(myRsvpRow.extra_guests) || 0) : 0;
      if (curExtra <= 0) return;
      const inputEl = document.getElementById('rsvp-extra-names');
      const namesVal = inputEl ? inputEl.value : (state.extraGuestNamesDraft || '');
      const targetStatus = myRsvpRow?.status === 'late' ? 'late' : 'in';
      const payload = {
        dinnerId: tw.dinner.id,
        status: targetStatus,
        extraGuests: curExtra,
        extraGuestNames: namesVal,
      };
      if (targetStatus === 'late') {
        payload.etaMinutes = myRsvpRow?.eta_minutes || 15;
      }
      await api('/api/week/rsvp', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      state.extraGuestNamesDraft = null;
      toast(namesVal.trim() ? 'Guest name(s) saved!' : 'Guest name(s) cleared');
      await refreshBootstrap();
    } else if (action === 'save-rsvp-note') {
      const tw = state.bootstrap?.thisWeek;
      if (!tw?.dinner) return;
      const inputEl = document.getElementById('rsvp-out-note');
      const noteVal = inputEl ? inputEl.value : (state.rsvpExcuseDraft || '');
      await api('/api/week/rsvp', {
        method: 'POST',
        body: JSON.stringify({
          dinnerId: tw.dinner.id,
          status: 'out',
          note: noteVal,
        }),
      });
      state.rsvpExcuseDraft = null;
      toast(noteVal.trim() ? 'Sellout excuse saved!' : 'Excuse cleared');
      await refreshBootstrap();
    } else if (action === 'insert-mention') {
      insertMentionIntoComment(actEl.dataset.name || '', false);
    } else if (action === 'pick-mention') {
      insertMentionIntoComment(actEl.dataset.name || '', true);
    } else if (action === 'reply-comment') {
      const commentId = Number(actEl.dataset.commentId);
      const target = (state.bootstrap?.thisWeek?.comments || []).find((c) => Number(c.id) === commentId);
      if (!target) return;
      const authorName =
        target.user_name ||
        (state.bootstrap?.users || []).find((x) => x.slug === target.user_slug)?.name ||
        target.user_slug;
      const flat = String(target.body || '').replace(/\s+/g, ' ').trim();
      state.commentDinnerId = state.bootstrap?.thisWeek?.dinner?.id ?? null;
      state.replyToCommentId = commentId;
      state.replyToAuthorName = authorName;
      state.replyToSnippet = flat.length > 70 ? `${flat.slice(0, 67)}…` : flat;
      render();
      document.getElementById('week-comment-input')?.focus();
    } else if (action === 'cancel-reply-comment') {
      state.replyToCommentId = null;
      state.replyToAuthorName = '';
      state.replyToSnippet = '';
      render();
      document.getElementById('week-comment-input')?.focus();
    } else if (action === 'post-comment') {
      const tw = state.bootstrap?.thisWeek;
      const dinnerId = Number(actEl.dataset.dinnerId || tw?.dinner?.id || 0);
      if (!dinnerId) return;
      const inputEl = document.getElementById('week-comment-input');
      const rawText = inputEl ? inputEl.value : (state.commentDraft || '');
      if (!rawText.trim()) {
        toast('Write a comment first');
        inputEl?.focus();
        return;
      }
      const parentCommentId = state.replyToCommentId || undefined;
      actEl.disabled = true;
      try {
        const res = await api('/api/week/comment', {
          method: 'POST',
          body: JSON.stringify({ dinnerId, body: rawText, ...(parentCommentId ? { parentCommentId } : {}) }),
        });
        const wasReply = Boolean(parentCommentId);
        state.commentDraft = '';
        state.replyToCommentId = null;
        state.replyToAuthorName = '';
        state.replyToSnippet = '';
        if (state.bootstrap?.thisWeek?.dinner?.id === dinnerId) {
          state.bootstrap.thisWeek.comments = res.comments || [];
        }
        render();
        const notified = Array.isArray(res.notifiedSlugs) ? res.notifiedSlugs : [];
        if (res.notifiedEveryone) {
          toast(
            res.pushResult?.sent > 0
              ? `${wasReply ? 'Reply posted' : 'Comment posted'} · Notified everyone`
              : `${wasReply ? 'Reply posted' : 'Comment posted'} · Sent to crew (no push set up)`,
          );
        } else if (notified.length > 0) {
          const users = state.bootstrap?.users || [];
          const names = notified
            .map((s) => users.find((u) => u.slug === s)?.name || s)
            .map((n) => `@${n}`)
            .join(', ');
          toast(
            res.pushResult?.sent > 0
              ? `${wasReply ? 'Reply posted' : 'Comment posted'} · Notified ${names}`
              : `${wasReply ? 'Reply posted' : 'Comment posted'} · For ${names} (no push set up)`,
          );
        } else {
          toast(wasReply ? 'Reply posted' : 'Comment posted');
        }
      } finally {
        actEl.disabled = false;
      }
    } else if (action === 'delete-comment') {
      const commentId = Number(actEl.dataset.commentId);
      if (!commentId) return;
      const res = await api(`/api/week/comment?id=${commentId}`, { method: 'DELETE' });
      if (state.replyToCommentId === commentId) {
        state.replyToCommentId = null;
        state.replyToAuthorName = '';
        state.replyToSnippet = '';
      }
      if (state.bootstrap?.thisWeek && res.dinnerId === state.bootstrap.thisWeek.dinner?.id) {
        state.bootstrap.thisWeek.comments = res.comments || [];
      }
      render();
      toast('Comment deleted');
    } else if (action === 'open-crew-rsvp-modal') {
      openCrewRsvpModal(
        actEl.dataset.dinnerId ? Number(actEl.dataset.dinnerId) : null,
        actEl.dataset.focusSlug || null,
      );
    } else if (action === 'proxy-rsvp') {
      const dinnerId = Number(actEl.dataset.dinnerId);
      const userSlug = actEl.dataset.userSlug;
      const status = actEl.dataset.status;
      if (!dinnerId || !userSlug || !['in', 'late', 'out', 'clear'].includes(status)) return;
      const noteEl = document.getElementById('crew-rsvp-note-input');
      const noteVal = noteEl ? noteEl.value.trim() : '';
      const payload = {
        dinnerId,
        userSlug,
        status,
        ...(status === 'late' ? { etaMinutes: 15 } : {}),
        ...(status !== 'clear' && noteVal ? { note: noteVal } : {}),
      };
      actEl.disabled = true;
      try {
        await api('/api/week/rsvp', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        if (noteEl && noteVal && status !== 'clear') noteEl.value = '';
        const memberName = (state.bootstrap?.users || []).find((u) => u.slug === userSlug)?.name || userSlug;
        const statusMsg =
          status === 'in'
            ? 'In'
            : status === 'late'
              ? 'Running 15m late'
              : status === 'out'
                ? 'Can’t make it'
                : 'Cleared';
        toast(`Updated ${memberName}: ${statusMsg}`);
        state.crewRsvpFocusSlug = userSlug;
        await refreshBootstrap();
        renderCrewRsvpModalBody();
      } finally {
        actEl.disabled = false;
      }
    } else if (action === 'open-sellout-modal') {
      openSelloutModal(actEl.dataset.dinnerId ? Number(actEl.dataset.dinnerId) : null);
    } else if (action === 'toggle-member-sellout') {
      const dinnerId = Number(actEl.dataset.dinnerId);
      const userSlug = actEl.dataset.userSlug;
      const nextStatus = actEl.dataset.nextStatus === 'clear' ? 'clear' : 'out';
      const noteEl = document.getElementById('sellout-note-input');
      const noteVal = noteEl ? noteEl.value.trim() : '';
      const payload = { dinnerId, userSlug, status: nextStatus };
      if (nextStatus === 'out' && noteVal) {
        payload.note = noteVal;
      }
      await api('/api/week/rsvp', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (noteEl && nextStatus === 'out') noteEl.value = '';
      toast(nextStatus === 'clear' ? 'Sellout removed' : 'Sellout logged');
      await refreshBootstrap();
      renderSelloutModalBody();
    } else if (action === 'crew-view-host-history') {
      state.historyHost = actEl.dataset.host || '';
      state.historyPlaceId = null;
      state.historyQuery = '';
      setTab('history');
    } else if (action === 'set-star') {
      state.ratingScore = Number(actEl.dataset.score);
      document.querySelectorAll('#last-dinner-stars .star-btn').forEach((btn) => {
        btn.classList.toggle('on', Number(btn.dataset.score) <= state.ratingScore);
      });
    } else if (action === 'submit-rate') {
      const dish = document.getElementById('rate-dish-input')?.value || '';
      const appetizer = document.getElementById('rate-appetizer-input')?.value || '';
      const priceVal = document.getElementById('rate-price-input')?.value || '';
      const comment = document.getElementById('rate-comment-input')?.value || '';
      await api('/api/week/rate', {
        method: 'POST',
        body: JSON.stringify({
          dinnerId: Number(actEl.dataset.dinnerId),
          score: state.ratingScore,
          dish,
          appetizer,
          comment,
          price: priceVal || null,
        }),
      });
      state.places = [];
      state.placeReviews = {};
      toast('Review saved!');
      await refreshBootstrap();
    } else if (action === 'open-review-modal') {
      await openReviewModal(Number(actEl.dataset.dinnerId));
    } else if (action === 'open-photo-upload') {
      const dinnerId = Number(actEl.dataset.dinnerId || state.bootstrap?.recentDinners?.[0]?.id || state.bootstrap?.thisWeek?.dinner?.id);
      const srcElId = actEl.dataset.prefillSource;
      const isApp = actEl.dataset.prefillType === 'appetizer';
      const prefillVal = srcElId ? (document.getElementById(srcElId)?.value || '') : '';
      openMealPhotoModal(dinnerId, {
        prefillDish: !isApp ? prefillVal : '',
        prefillAppetizer: isApp ? prefillVal : '',
      });
    } else if (action === 'open-place-photo-upload') {
      const placeId = Number(actEl.dataset.placeId || state.selectedPlaceId);
      const cached = state.placeReviews[placeId];
      const placeName = cached?.place?.name || state.places.find((p) => Number(p.id) === placeId)?.name || '';
      const visits = cached?.visits || [];
      const activeMatches =
        Number(state.bootstrap?.thisWeek?.dinner?.restaurant_id || 0) === placeId
          ? state.bootstrap.thisWeek.dinner
          : null;
      const defaultId = Number(activeMatches?.id || visits[0]?.id || 0);
      openMealPhotoModal(defaultId, {
        placeName,
        extraDinners: visits.map((v) => ({ ...v, restaurant_name: placeName })),
      });
    } else if (action === 'submit-meal-photo') {
      if (!state.pendingPhotoUpload?.dataUrl) return toast('Choose a photo first');
      const dinnerId = Number(document.getElementById('photo-dinner-select')?.value || 0);
      if (!dinnerId) return toast('Pick a dinner first');
      const dish = document.getElementById('photo-dish-input')?.value || '';
      const appetizer = document.getElementById('photo-appetizer-input')?.value || '';
      const caption = document.getElementById('photo-caption-input')?.value || '';
      actEl.disabled = true;
      try {
        await api('/api/photos', {
          method: 'POST',
          body: JSON.stringify({
            dinnerId,
            imageData: state.pendingPhotoUpload.dataUrl,
            mimeType: state.pendingPhotoUpload.mimeType,
            width: state.pendingPhotoUpload.width,
            height: state.pendingPhotoUpload.height,
            dish,
            appetizer,
            caption,
          }),
        });
        state.pendingPhotoUpload = null;
        state.places = [];
        state.placeReviews = {};
        closeModal();
        toast('Meal photo posted!');
        await refreshBootstrap();
        if (state.tab === 'places') {
          await loadPlacesIfNeeded();
          render();
        } else if (state.tab === 'history') {
          await loadHistory(false);
        }
      } finally {
        if (document.body.contains(actEl)) actEl.disabled = false;
      }
    } else if (action === 'upload-modal-photo') {
      if (!state.pendingModalPhoto?.dataUrl) return toast('Choose a photo first');
      const dinnerId = Number(actEl.dataset.dinnerId);
      const dish = document.getElementById('modal-rate-dish')?.value || '';
      const appetizer = document.getElementById('modal-rate-appetizer')?.value || '';
      const caption = document.getElementById('modal-photo-caption')?.value || '';
      actEl.disabled = true;
      await api('/api/photos', {
        method: 'POST',
        body: JSON.stringify({
          dinnerId,
          imageData: state.pendingModalPhoto.dataUrl,
          mimeType: state.pendingModalPhoto.mimeType,
          width: state.pendingModalPhoto.width,
          height: state.pendingModalPhoto.height,
          dish,
          appetizer,
          caption,
        }),
      });
      state.pendingModalPhoto = null;
      state.places = [];
      state.placeReviews = {};
      toast('Meal photo uploaded!');
      await refreshBootstrap();
      if (state.tab === 'history') await loadHistory(false);
      await openReviewModal(dinnerId);
    } else if (action === 'view-meal-photo') {
      state.lightboxConfirmDeleteId = null;
      const photoId = Number(actEl.dataset.photoId);
      const galleryIds = parsePhotoIdCsv(actEl.dataset.galleryIds);
      const returnDinner = actEl.dataset.returnDinner ? Number(actEl.dataset.returnDinner) : null;
      openPhotoLightboxModal(photoId, galleryIds, returnDinner);
    } else if (action === 'back-to-dinner-modal') {
      state.lightboxConfirmDeleteId = null;
      await openReviewModal(Number(actEl.dataset.dinnerId));
    } else if (action === 'arm-delete-photo') {
      state.lightboxConfirmDeleteId = Number(actEl.dataset.photoId);
      openPhotoLightboxModal(
        Number(actEl.dataset.photoId),
        parsePhotoIdCsv(actEl.dataset.galleryIds),
        actEl.dataset.returnDinner ? Number(actEl.dataset.returnDinner) : null,
      );
    } else if (action === 'cancel-delete-photo') {
      state.lightboxConfirmDeleteId = null;
      openPhotoLightboxModal(
        Number(actEl.dataset.photoId),
        parsePhotoIdCsv(actEl.dataset.galleryIds),
        actEl.dataset.returnDinner ? Number(actEl.dataset.returnDinner) : null,
      );
    } else if (action === 'confirm-delete-photo') {
      const photoId = Number(actEl.dataset.photoId);
      const galleryIds = parsePhotoIdCsv(actEl.dataset.galleryIds).filter((id) => id !== photoId);
      const returnDinner = actEl.dataset.returnDinner ? Number(actEl.dataset.returnDinner) : null;
      await api(`/api/photos/${photoId}`, { method: 'DELETE' });
      delete state.photosById[photoId];
      state.lightboxConfirmDeleteId = null;
      state.places = [];
      state.placeReviews = {};
      toast('Photo deleted');
      await refreshBootstrap();
      if (state.tab === 'places') {
        await loadPlacesIfNeeded();
        render();
      } else if (state.tab === 'history') {
        await loadHistory(false);
      }
      if (returnDinner) {
        await openReviewModal(returnDinner);
      } else if (galleryIds.length > 0 && state.photosById[galleryIds[0]]) {
        openPhotoLightboxModal(galleryIds[0], galleryIds, null);
      } else {
        closeModal();
      }
    } else if (action === 'set-modal-star') {
      state.modalRatingScore = Number(actEl.dataset.score);
      document.querySelectorAll('#modal-review-stars .star-btn').forEach((btn) => {
        btn.classList.toggle('on', Number(btn.dataset.score) <= state.modalRatingScore);
      });
    } else if (action === 'submit-modal-rate') {
      const dinnerId = Number(actEl.dataset.dinnerId);
      const dish = document.getElementById('modal-rate-dish')?.value || '';
      const appetizer = document.getElementById('modal-rate-appetizer')?.value || '';
      const priceVal = document.getElementById('modal-rate-price')?.value || '';
      const comment = document.getElementById('modal-rate-comment')?.value || '';
      const caption = document.getElementById('modal-photo-caption')?.value || '';
      await api('/api/week/rate', {
        method: 'POST',
        body: JSON.stringify({
          dinnerId,
          score: state.modalRatingScore,
          dish,
          appetizer,
          comment,
          price: priceVal || null,
        }),
      });
      if (state.pendingModalPhoto?.dataUrl) {
        await api('/api/photos', {
          method: 'POST',
          body: JSON.stringify({
            dinnerId,
            imageData: state.pendingModalPhoto.dataUrl,
            mimeType: state.pendingModalPhoto.mimeType,
            width: state.pendingModalPhoto.width,
            height: state.pendingModalPhoto.height,
            dish,
            appetizer,
            caption,
          }),
        });
        state.pendingModalPhoto = null;
      }
      state.places = [];
      state.placeReviews = {};
      closeModal();
      toast('Review saved!');
      await refreshBootstrap();
      if (state.tab === 'places') {
        await loadPlacesIfNeeded();
        render();
      } else if (state.tab === 'history') {
        await loadHistory(false);
      }
    } else if (action === 'set-picker-vote-mode') {
      state.pickerKeepNightVote = actEl.dataset.keep === '1';
      document.querySelectorAll('#picker-vote-mode-group .day-toggle-btn').forEach((btn) => {
        btn.classList.toggle('active', (btn.dataset.keep === '1') === state.pickerKeepNightVote);
      });
      const dayWrap = document.getElementById('picker-day-wrap');
      if (dayWrap) dayWrap.style.display = state.pickerKeepNightVote ? 'none' : 'block';
    } else if (action === 'set-picker-day') {
      state.pickerDay = normalizeWeekdayUi(actEl.dataset.day);
      document.querySelectorAll('#picker-day-group .day-toggle-btn').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.day === state.pickerDay);
      });
    } else if (action === 'set-picker-filter') {
      state.pickerFilter = actEl.dataset.filter || 'all';
      document.querySelectorAll('#picker-filter-pills .filter-pill').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.filter === state.pickerFilter);
      });
      const qVal = document.getElementById('picker-q')?.value || '';
      renderPickerOptions(actEl.dataset.mode || 'pick', actEl.dataset.dinnerId || '', qVal);
    } else if (action === 'set-poll-filter') {
      state.pollFilter = actEl.dataset.filter || 'all';
      document.querySelectorAll('#poll-filter-pills .filter-pill').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.filter === state.pollFilter);
      });
      renderPollBuilderBody();
    } else if (action === 'open-picker') {
      const d = state.bootstrap.thisWeek.dinner;
      const dinnerId = Number(actEl.dataset.dinnerId || d.id);
      const dinnerDate = actEl.dataset.date || d.dinner_date;
      const dayOfWeek = actEl.dataset.day || d.day_of_week;
      const hostLabel = actEl.dataset.host || d.host_label;
      const nightOpen = actEl.dataset.nightOpen === '1';
      await openPlacePickerModal('pick', dinnerId, dinnerDate, { dayOfWeek, hostLabel, nightOpen });
    } else if (action === 'open-poll-builder') {
      const dinnerId = Number(actEl.dataset.dinnerId || state.bootstrap?.thisWeek?.dinner?.id);
      await openPollBuilderModal(dinnerId);
    } else if (action === 'open-lucky') {
      const d = state.bootstrap?.thisWeek?.dinner;
      const dinnerId = Number(actEl.dataset.dinnerId || d?.id);
      await openLuckyModal(dinnerId, {
        mode: actEl.dataset.luckyMode === 'poll' ? 'poll' : 'pick',
        dayOfWeek: actEl.dataset.day || d?.day_of_week,
        hostLabel: actEl.dataset.host || d?.host_label,
        dinnerDate: actEl.dataset.date || d?.dinner_date,
        nightOpen: actEl.dataset.nightOpen === '1',
      });
    } else if (action === 'set-lucky-mode') {
      const nextMode = actEl.dataset.mode === 'poll' ? 'poll' : 'pick';
      if (state.luckyMode !== nextMode) {
        state.luckyMode = nextMode;
        state.luckySeenIds = [];
        await runLuckyDraw();
      }
    } else if (action === 'set-lucky-pool') {
      const nextPool = actEl.dataset.pool || 'any';
      if (state.luckyPool !== nextPool) {
        state.luckyPool = nextPool;
        state.luckySeenIds = [];
        await runLuckyDraw();
      }
    } else if (action === 'set-lucky-count') {
      const nextCount = Number(actEl.dataset.count);
      if (Number.isInteger(nextCount) && nextCount >= 2 && nextCount <= 6 && state.luckyPollCount !== nextCount) {
        state.luckyPollCount = nextCount;
        await runLuckyDraw();
      }
    } else if (action === 'lucky-reroll') {
      await runLuckyDraw();
    } else if (action === 'lucky-swap-one') {
      const replaceId = Number(actEl.dataset.placeId);
      const idx = state.luckyPlaces.findIndex((p) => p.id === replaceId);
      if (idx < 0 || state.luckyLoading) return;
      const excludeIds = [...new Set([...state.luckySeenIds, ...state.luckyPlaces.map((p) => p.id)])];
      const res = await api('/api/week/lucky', {
        method: 'POST',
        body: JSON.stringify({
          dinnerId: state.luckyDinnerId,
          mode: 'pick',
          pool: state.luckyPool,
          excludeIds,
        }),
      });
      if (res.place && !state.luckyPlaces.some((p) => p.id === res.place.id)) {
        const next = [...state.luckyPlaces];
        next[idx] = res.place;
        state.luckyPlaces = next;
        state.luckySeenIds = [...new Set([...state.luckySeenIds, res.place.id])].slice(-30);
        renderLuckyModalContent();
      } else {
        toast('No other matching spots available to swap');
      }
    } else if (action === 'lucky-remove-one') {
      if (state.luckyPlaces.length <= 2) return toast('Poll needs at least 2 places');
      const removeId = Number(actEl.dataset.placeId);
      state.luckyPlaces = state.luckyPlaces.filter((p) => p.id !== removeId);
      renderLuckyModalContent();
    } else if (action === 'lucky-edit-poll') {
      if (state.luckyPlaces.length < 2) return toast('Select at least 2 places');
      await openPollBuilderModal(
        state.luckyDinnerId,
        state.luckyPlaces.map((p) => p.id),
      );
    } else if (action === 'lucky-confirm-pick') {
      const picked = state.luckyPlaces[0];
      if (!picked) return toast('Draw a spot first');
      const keepNight = state.pickerAllowKeepNightVote && state.pickerKeepNightVote;
      const body = keepNight
        ? { dinnerId: state.luckyDinnerId, restaurantId: picked.id, keepNightVote: true }
        : { dinnerId: state.luckyDinnerId, restaurantId: picked.id, dayOfWeek: state.pickerDay, keepNightVote: false };
      await api('/api/week/pick-place', { method: 'POST', body: JSON.stringify(body) });
      closeModal();
      toast(keepNight ? `Spot set: ${picked.name}! Tue/Wed vote stays open.` : `Locked in ${picked.name} (${state.pickerDay})!`);
      await refreshBootstrap();
    } else if (action === 'lucky-confirm-poll') {
      if (state.luckyPlaces.length < 2) return toast('Poll needs at least 2 places');
      const keepNight = state.pickerAllowKeepNightVote && state.pickerKeepNightVote;
      await api('/api/week/create-poll', {
        method: 'POST',
        body: JSON.stringify({
          dinnerId: state.luckyDinnerId,
          restaurantIds: state.luckyPlaces.map((p) => p.id),
          keepNightVote: keepNight,
          dayOfWeek: keepNight ? undefined : state.pickerDay,
        }),
      });
      closeModal();
      toast('Random place poll live!');
      await refreshBootstrap();
    } else if (action === 'toggle-poll-place') {
      const placeId = Number(actEl.dataset.placeId);
      const idx = state.pollCandidateIds.indexOf(placeId);
      if (idx >= 0) {
        state.pollCandidateIds = state.pollCandidateIds.filter((id) => id !== placeId);
      } else {
        if (state.pollCandidateIds.length >= 6) return toast('Poll supports up to 6 places');
        state.pollCandidateIds = [...state.pollCandidateIds, placeId];
      }
      renderPollBuilderBody();
    } else if (action === 'remove-poll-chip') {
      const placeId = Number(actEl.dataset.placeId);
      state.pollCandidateIds = state.pollCandidateIds.filter((id) => id !== placeId);
      renderPollBuilderBody();
    } else if (action === 'poll-fill-random') {
      const dinnerId = Number(actEl.dataset.dinnerId || state.bootstrap?.thisWeek?.dinner?.id);
      try {
        const res = await api('/api/week/lucky', {
          method: 'POST',
          body: JSON.stringify({
            dinnerId,
            mode: 'poll',
            count: 4,
            excludeIds: state.pollCandidateIds,
          }),
        });
        state.pollCandidateIds = (res.places || []).map((p) => p.id);
      } catch {
        const todayIso = getTodayCentralIso();
        const cutoff = new Date(Date.now() - 56 * 86400000).toISOString().slice(0, 10);
        const pool = state.places.filter((p) => {
          if (p.is_closed) return false;
          const lv = effectiveLastVisited(p, todayIso);
          return !lv || lv < cutoff;
        });
        const openFallback = state.places.filter((p) => !p.is_closed);
        const source = [...(pool.length >= 4 ? pool : openFallback)];
        for (let i = source.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [source[i], source[j]] = [source[j], source[i]];
        }
        state.pollCandidateIds = source.slice(0, 4).map((p) => p.id);
      }
      renderPollBuilderBody();
    } else if (action === 'poll-create-and-add') {
      const nameEl = document.getElementById('poll-new-name');
      const name = nameEl?.value?.trim();
      if (!name) return toast('Enter a restaurant name');
      const created = await api('/api/places', { method: 'POST', body: JSON.stringify({ name }) });
      state.places = [created.place, ...state.places];
      if (!state.pollCandidateIds.includes(created.place.id)) {
        if (state.pollCandidateIds.length >= 6) return toast('Poll supports up to 6 places');
        state.pollCandidateIds = [...state.pollCandidateIds, created.place.id];
      }
      if (nameEl) nameEl.value = '';
      renderPollBuilderBody();
      toast(`Added ${created.place.name}`);
    } else if (action === 'submit-place-poll') {
      if (state.pollCandidateIds.length < 2) return toast('Select at least 2 places');
      const dinnerId = Number(actEl.dataset.dinnerId);
      const keepNightVote = actEl.dataset.nightOpen === '1';
      await api('/api/week/create-poll', {
        method: 'POST',
        body: JSON.stringify({
          dinnerId,
          restaurantIds: state.pollCandidateIds,
          keepNightVote,
          dayOfWeek: keepNightVote ? undefined : actEl.dataset.day,
        }),
      });
      closeModal();
      toast('Place poll live!');
      await refreshBootstrap();
    } else if (action === 'close-place-poll') {
      const dinnerId = Number(actEl.dataset.dinnerId || state.bootstrap?.thisWeek?.dinner?.id);
      await api('/api/week/close-poll', {
        method: 'POST',
        body: JSON.stringify({ dinnerId }),
      });
      toast('Winning place set!');
      await refreshBootstrap();
    } else if (action === 'open-backfill') {
      await openPlacePickerModal('backfill', Number(actEl.dataset.dinnerId), actEl.dataset.date);
    } else if (action === 'confirm-place-choice') {
      const mode = actEl.dataset.mode;
      const dinnerId = Number(actEl.dataset.dinnerId);
      const placeId = Number(actEl.dataset.placeId);
      if (mode === 'backfill') {
        await api(`/api/dinners/${dinnerId}/backfill`, { method: 'POST', body: JSON.stringify({ restaurantId: placeId }) });
        closeModal();
        toast('History place updated!');
        await refreshBootstrap();
        if (state.tab === 'history') await loadHistory(false);
      } else {
        const body = state.pickerKeepNightVote
          ? { dinnerId, restaurantId: placeId, keepNightVote: true }
          : { dinnerId, restaurantId: placeId, dayOfWeek: state.pickerDay, keepNightVote: false };
        await api('/api/week/pick-place', { method: 'POST', body: JSON.stringify(body) });
        closeModal();
        toast(state.pickerKeepNightVote ? 'Spot set! Tue/Wed night vote stays open.' : `Locked in (${state.pickerDay}, no vote)!`);
        await refreshBootstrap();
      }
    } else if (action === 'picker-create-and-use') {
      const name = document.getElementById('picker-new-name')?.value?.trim();
      if (!name) return toast('Enter a restaurant name');
      const created = await api('/api/places', { method: 'POST', body: JSON.stringify({ name }) });
      state.places = [created.place, ...state.places];
      const mode = actEl.dataset.mode;
      const dinnerId = Number(actEl.dataset.dinnerId);
      if (mode === 'backfill') {
        await api(`/api/dinners/${dinnerId}/backfill`, { method: 'POST', body: JSON.stringify({ restaurantId: created.place.id }) });
        closeModal();
        await refreshBootstrap();
        if (state.tab === 'history') await loadHistory(false);
        toast(`Added & linked ${created.place.name}`);
      } else {
        const body = state.pickerKeepNightVote
          ? { dinnerId, restaurantId: created.place.id, keepNightVote: true }
          : { dinnerId, restaurantId: created.place.id, dayOfWeek: state.pickerDay, keepNightVote: false };
        await api('/api/week/pick-place', { method: 'POST', body: JSON.stringify(body) });
        closeModal();
        await refreshBootstrap();
        toast(state.pickerKeepNightVote ? `Added & set ${created.place.name}` : `Added & locked ${created.place.name}`);
      }
    } else if (action === 'open-pass-swap') {
      const dinnerId = Number(actEl.dataset.dinnerId) || state.bootstrap?.thisWeek?.dinner?.id;
      openPassSwapModal(dinnerId);
    } else if (action === 'open-change-night') {
      openChangeNightModal(Number(actEl.dataset.dinnerId));
    } else if (action === 'pick-night-day') {
      if (actEl.disabled) return;
      state.changeNightDay = normalizeWeekdayUi(actEl.dataset.day);
      document.querySelectorAll('.day-toggle-btn[data-action="pick-night-day"]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.day === state.changeNightDay);
      });
      document.querySelectorAll('.btn[data-action="pick-night-day"]').forEach((btn) => {
        const isSel = btn.dataset.day === state.changeNightDay;
        btn.classList.toggle('btn-primary', isSel);
        btn.classList.toggle('btn-outline', !isSel);
      });
    } else if (action === 'exec-change-night') {
      const dinnerId = Number(actEl.dataset.dinnerId) || state.bootstrap?.thisWeek?.dinner?.id;
      const dayOfWeek = state.changeNightDay;
      if (!dayOfWeek) {
        toast('Choose a night first');
        return;
      }
      const prevLabel = actEl.textContent;
      actEl.disabled = true;
      actEl.textContent = 'Updating…';
      try {
        const res = await api('/api/week/night', {
          method: 'POST',
          body: JSON.stringify({ dinnerId, dayOfWeek }),
        });
        closeModal();
        const updatedDate = res?.dinner?.dinner_date ? ` (${fmtShortDate(res.dinner.dinner_date)})` : '';
        toast(
          res.changed
            ? `Night updated to ${dayOfWeek}${updatedDate} & crew notified`
            : `Night stays ${dayOfWeek}${updatedDate}`,
        );
        await refreshBootstrap();
      } catch (err) {
        actEl.disabled = false;
        actEl.textContent = prevLabel;
        toast(err?.message || 'Could not update dinner night');
      }
    } else if (action === 'open-change-time') {
      openChangeTimeModal(Number(actEl.dataset.dinnerId));
    } else if (action === 'pick-time-preset') {
      const val = actEl.dataset.time;
      const input = document.getElementById('change-time-input');
      if (input && val) input.value = val;
      document.querySelectorAll('[data-action="pick-time-preset"]').forEach((btn) => {
        btn.classList.toggle('btn-primary', btn.dataset.time === val);
        btn.classList.toggle('btn-outline', btn.dataset.time !== val);
      });
    } else if (action === 'exec-change-time') {
      const dinnerId = Number(actEl.dataset.dinnerId) || state.bootstrap?.thisWeek?.dinner?.id;
      const input = document.getElementById('change-time-input');
      const startTime = input ? input.value.trim() : '';
      if (!startTime) {
        toast('Choose a start time first');
        return;
      }
      actEl.disabled = true;
      actEl.textContent = 'Updating…';
      try {
        const res = await api('/api/week/time', {
          method: 'POST',
          body: JSON.stringify({ dinnerId, startTime }),
        });
        closeModal();
        toast(res.changed ? `Time updated to ${fmtTime(startTime)} & crew notified` : `Time stays ${fmtTime(startTime)}`);
        await refreshBootstrap();
      } catch (err) {
        actEl.disabled = false;
        actEl.textContent = 'Update time & notify';
        toast(err?.message || 'Could not update dinner time');
      }
    } else if (action === 'open-cancel-night') {
      openCancelNightModal(Number(actEl.dataset.dinnerId));
    } else if (action === 'exec-cancel-night') {
      const dinnerId = Number(actEl.dataset.dinnerId) || state.bootstrap?.thisWeek?.dinner?.id;
      const reasonEl = document.getElementById('cancel-night-reason');
      const reason = reasonEl ? reasonEl.value.trim() : '';
      actEl.disabled = true;
      actEl.textContent = 'Cancelling…';
      try {
        await api('/api/week/cancel', {
          method: 'POST',
          body: JSON.stringify({ dinnerId, reason }),
        });
        closeModal();
        toast('Night cancelled & crew notified');
        await refreshBootstrap();
      } catch (err) {
        actEl.disabled = false;
        actEl.textContent = 'Cancel night & notify';
        toast(err?.message || 'Could not cancel night');
      }
    } else if (action === 'restore-night') {
      const dinnerId = Number(actEl.dataset.dinnerId) || state.bootstrap?.thisWeek?.dinner?.id;
      await api('/api/week/restore', {
        method: 'POST',
        body: JSON.stringify({ dinnerId }),
      });
      toast('Night restored & crew notified');
      await refreshBootstrap();
    } else if (action === 'exec-rotation') {
      const rotButtons = Array.from(document.querySelectorAll('[data-action="exec-rotation"]'));
      rotButtons.forEach((btn) => {
        btn.disabled = true;
      });
      try {
        const dinnerId = Number(actEl.dataset.dinnerId) || state.bootstrap?.thisWeek?.dinner?.id;
        const targetDinnerId = actEl.dataset.targetDinnerId ? Number(actEl.dataset.targetDinnerId) : undefined;
        const res = await api('/api/week/rotation', {
          method: 'POST',
          body: JSON.stringify({
            dinnerId,
            action: actEl.dataset.rot,
            targetSlug: actEl.dataset.target || undefined,
            targetDinnerId,
          }),
        });
        closeModal();
        const newHost = res?.dinner?.host_label;
        toast(newHost ? `Host updated to ${newHost}` : 'Rotation updated');
        await refreshBootstrap();
      } catch (err) {
        rotButtons.forEach((btn) => {
          btn.disabled = false;
        });
        toast(err?.message || 'Could not update rotation');
      }
    } else if (action === 'rot-move-up' || action === 'rot-move-down') {
      syncRotationDraftFromBootstrap(false);
      const slug = actEl.dataset.slug;
      const order = [...(state.rotationDraftOrder || [])];
      const idx = order.indexOf(slug);
      const nextIdx = action === 'rot-move-up' ? idx - 1 : idx + 1;
      if (idx >= 0 && nextIdx >= 0 && nextIdx < order.length) {
        [order[idx], order[nextIdx]] = [order[nextIdx], order[idx]];
        state.rotationDraftOrder = order;
        state.rotationDraftDirty = computeRotationDirty(order);
        render();
      }
    } else if (action === 'rot-toggle-member') {
      syncRotationDraftFromBootstrap(false);
      const slug = actEl.dataset.slug;
      const order = [...(state.rotationDraftOrder || [])];
      const idx = order.indexOf(slug);
      if (idx >= 0) {
        if (order.length <= 1) {
          toast('At least one host must remain in the rotation');
          return;
        }
        order.splice(idx, 1);
      } else if (slug) {
        order.push(slug);
      }
      state.rotationDraftOrder = order;
      state.rotationDraftDirty = computeRotationDirty(order);
      render();
    } else if (action === 'reset-rotation-draft') {
      syncRotationDraftFromBootstrap(true);
      render();
    } else if (action === 'save-rotation-order') {
      syncRotationDraftFromBootstrap(false);
      const order = state.rotationDraftOrder || [];
      if (order.length === 0) {
        toast('Select at least one host');
        return;
      }
      state.rotationSaving = true;
      render();
      try {
        await api('/api/rotation/order', {
          method: 'POST',
          body: JSON.stringify({
            order,
            applyToUpcoming: state.rotationApplyUpcoming,
          }),
        });
        state.rotationDraftDirty = false;
        state.rotationSaving = false;
        toast('Rotation order saved');
        await refreshBootstrap();
      } catch (err) {
        state.rotationSaving = false;
        render();
        toast(err?.message || 'Could not save rotation order');
      }
    } else if (action === 'filter-host') {
      state.historyHost = actEl.dataset.host;
      loadHistory(false);
    } else if (action === 'filter-places') {
      state.placesFilter = actEl.dataset.filter || 'all';
      state.placesPage = 1;
      render();
    } else if (action === 'places-page') {
      const targetPage = Number(actEl.dataset.page);
      if (Number.isFinite(targetPage) && targetPage >= 1) {
        state.placesPage = targetPage;
        render();
        const topEl = document.getElementById('places-list-top');
        if (topEl) {
          const rect = topEl.getBoundingClientRect();
          if (rect.top < 72) topEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }
    } else if (action === 'focus-trophy') {
      state.placesQuery = '';
      state.selectedPlaceId = Number(actEl.dataset.placeId);
      state.syncPageToSelectedPlace = true;
      state.placesFilter = actEl.dataset.placeUntried === '1' ? 'untried' : 'all';
      syncPlacesFilterToSelected();
      render();
    } else if (action === 'focus-place') {
      state.placesQuery = '';
      state.selectedPlaceId = Number(actEl.dataset.placeId);
      state.syncPageToSelectedPlace = true;
      state.placesFilter = actEl.dataset.placeUntried === '1' ? 'untried' : 'all';
      syncPlacesFilterToSelected();
      setTab('places');
    } else if (action === 'filter-place-history') {
      state.historyPlaceId = Number(actEl.dataset.placeId);
      state.historyHost = '';
      state.historyQuery = '';
      setTab('history');
    } else if (action === 'clear-place-filter') {
      state.historyPlaceId = null;
      loadHistory(false);
    } else if (action === 'load-more-history') {
      loadHistory(true);
    } else if (action === 'select-place') {
      state.selectedPlaceId = Number(actEl.dataset.placeId);
      render();
    } else if (action === 'open-new-place') {
      openNewPlaceModal();
    } else if (action === 'create-place') {
      const name = document.getElementById('np-name')?.value?.trim();
      const address = document.getElementById('np-addr')?.value?.trim();
      const city = document.getElementById('np-city')?.value?.trim();
      if (!name) return toast('Name is required');
      const res = await api('/api/places', { method: 'POST', body: JSON.stringify({ name, address, city }) });
      state.places = [res.place, ...state.places];
      state.placesFilter = (res.place.visit_count || 0) === 0 ? 'untried' : 'all';
      state.placesQuery = '';
      state.selectedPlaceId = res.place.id;
      state.syncPageToSelectedPlace = true;
      closeModal();
      toast(`Saved ${res.place.name}`);
      render();
    } else if (action === 'enable-push' || action === 'walk-enable-push') {
      const inSettings = Boolean(document.getElementById('settings-push-feedback'));
      await enableWebPush();
      if (inSettings) openSettingsModal();
    } else if (action === 'test-push') {
      await runTestNotification();
    } else if (action === 'open-walkthrough') {
      showWalkthrough(0);
    } else if (action === 'walk-prev') {
      showWalkthrough(Math.max(0, state.walkStep - 1));
    } else if (action === 'walk-next') {
      showWalkthrough(state.walkStep + 1);
    } else if (action === 'walk-close') {
      closeModal();
      if (!state.bootstrap.user.walkthrough_seen) {
        await api('/api/user/walkthrough', { method: 'POST', body: '{}' });
        state.bootstrap.user.walkthrough_seen = true;
      }
    } else if (action === 'open-report') {
      openReportIssueModal();
    } else if (action === 'submit-issue') {
      const title = document.getElementById('issue-title')?.value?.trim();
      const category = document.getElementById('issue-category')?.value || 'bug';
      const description = document.getElementById('issue-desc')?.value?.trim();
      if (!title || !description) return toast('Enter a title and description');
      actEl.disabled = true;
      try {
        const shot = state.pendingIssueScreenshot;
        const res = await api('/api/issues', {
          method: 'POST',
          body: JSON.stringify({
            title,
            category,
            description,
            pageContext: actEl.dataset.ctx,
            imageData: shot?.dataUrl || null,
            width: shot?.width ?? null,
            height: shot?.height ?? null,
          }),
        });
        state.pendingIssueScreenshot = null;
        toast('Issue reported & queued for OpenBot!');
        showIssueSubmitted(res.issue || { id: 0, webhook_status: 'saved' });
      } catch (err) {
        const fb = document.getElementById('issue-feedback');
        if (fb) {
          fb.innerHTML = `<div style="font-size:12px;color:#ff8585;background:rgba(255,100,100,0.12);border:1px solid rgba(255,100,100,0.25);padding:8px 10px;border-radius:8px;line-height:1.35;margin-bottom:8px;">${esc(err.message || 'Submission rejected')}</div>`;
        }
        toast(err.message || 'Submission rejected');
      } finally {
        actEl.disabled = false;
      }
    } else if (action === 'remove-issue-screenshot') {
      state.pendingIssueScreenshot = null;
      const shotInput = document.getElementById('issue-screenshot-input');
      if (shotInput) shotInput.value = '';
      renderIssueScreenshotPreview(null);
    } else if (action === 'open-beer-modal') {
      openBeerModal();
    } else if (action === 'set-beer-star') {
      state.beerRating = Number(actEl.dataset.score) || 5;
      const row = document.getElementById('beer-star-row');
      if (row) {
        row.querySelectorAll('.star-btn').forEach((btn) => {
          btn.classList.toggle('on', Number(btn.dataset.score) <= state.beerRating);
        });
      }
    } else if (action === 'remove-beer-photo') {
      state.pendingBeerPhoto = null;
      const beerPhotoInput = document.getElementById('beer-photo-input');
      if (beerPhotoInput) beerPhotoInput.value = '';
      renderBeerPhotoPreview(null);
    } else if (action === 'view-beer-photo') {
      openBeerPhotoModal(Number(actEl.dataset.beerId));
    } else if (action === 'delete-beer') {
      const beerId = Number(actEl.dataset.beerId);
      const beer = (state.beers || []).find((b) => Number(b.id) === beerId);
      openModal(`
        <h2 class="hero-title" style="font-size:20px;margin-bottom:6px;">Delete this beer?</h2>
        <p class="hero-sub" style="margin-bottom:14px;"><strong>${esc(beer?.name || 'This beer')}</strong> and its photo will be removed for everyone.</p>
        <div class="btn-row" style="justify-content:flex-end;">
          <button class="btn btn-secondary btn-sm" data-action="close-modal">Cancel</button>
          <button class="btn btn-primary btn-sm" data-action="confirm-delete-beer" data-beer-id="${beerId}">Delete</button>
        </div>
      `);
    } else if (action === 'confirm-delete-beer') {
      const beerId = Number(actEl.dataset.beerId);
      actEl.disabled = true;
      await api(`/api/beers/${beerId}`, { method: 'DELETE' });
      state.beers = state.beers.filter((b) => Number(b.id) !== beerId);
      closeModal();
      toast('Beer deleted');
      await loadBeers();
    } else if (action === 'submit-beer') {
      const name = document.getElementById('beer-name')?.value?.trim();
      if (!name) return toast('Enter the beer name');
      const photo = state.pendingBeerPhoto;
      const payload = {
        name,
        brewery: document.getElementById('beer-brewery')?.value || '',
        style: document.getElementById('beer-style')?.value || '',
        purchasedWhere: document.getElementById('beer-where')?.value || '',
        notes: document.getElementById('beer-notes')?.value || '',
        rating: state.beerRating,
        imageData: photo?.dataUrl || null,
        width: photo?.width ?? null,
        height: photo?.height ?? null,
      };
      actEl.disabled = true;
      try {
        await api('/api/beers', { method: 'POST', body: JSON.stringify(payload) });
        state.pendingBeerPhoto = null;
        closeModal();
        toast(`Logged ${name}`);
        await loadBeers();
      } finally {
        actEl.disabled = false;
      }
    }
  } catch (err) {
    toast(err.message || 'Action failed');
  }
});

let searchTimer = null;
document.addEventListener('input', (e) => {
  if (e.target.id === 'night-vote-reason') {
    state.nightReasonDinnerId = state.bootstrap?.thisWeek?.dinner?.id ?? null;
    state.nightReasonDraft = e.target.value;
  } else if (e.target.id === 'rsvp-out-note') {
    state.rsvpExcuseDinnerId = state.bootstrap?.thisWeek?.dinner?.id ?? null;
    state.rsvpExcuseDraft = e.target.value;
  } else if (e.target.id === 'rsvp-extra-names') {
    state.extraGuestNamesDinnerId = state.bootstrap?.thisWeek?.dinner?.id ?? null;
    state.extraGuestNamesDraft = e.target.value;
  } else if (e.target.id === 'week-comment-input') {
    state.commentDinnerId = state.bootstrap?.thisWeek?.dinner?.id ?? null;
    state.commentDraft = e.target.value;
    updateCommentMentionMenu();
  } else if (e.target.id === 'picker-q') {
    const btn = document.querySelector('[data-action="picker-create-and-use"]');
    renderPickerOptions(btn?.dataset.mode || 'pick', btn?.dataset.dinnerId || '', e.target.value);
  } else if (e.target.id === 'poll-q') {
    state.pollSearchQuery = e.target.value;
    renderPollBuilderBody();
  } else if (e.target.id === 'history-search') {
    state.historyQuery = e.target.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => loadHistory(false), 220);
  } else if (e.target.id === 'places-search') {
    state.placesQuery = e.target.value;
    state.placesPage = 1;
    render();
  } else if (e.target.id === 'beer-search') {
    state.beersQuery = e.target.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => loadBeers(), 220);
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    const backdrop = document.getElementById('modal-backdrop');
    if (backdrop && !backdrop.classList.contains('hidden')) {
      closeModal();
      return;
    }
  }
  if (e.target.id === 'night-vote-reason' && e.key === 'Enter') {
    e.preventDefault();
    document.querySelector('[data-action="save-night-reason"]')?.click();
  } else if (e.target.id === 'rsvp-out-note' && e.key === 'Enter') {
    e.preventDefault();
    document.querySelector('[data-action="save-rsvp-note"]')?.click();
  } else if (e.target.id === 'rsvp-extra-names' && e.key === 'Enter') {
    e.preventDefault();
    document.querySelector('[data-action="save-extra-names"]')?.click();
  } else if (e.target.id === 'week-comment-input') {
    const menu = document.getElementById('comment-mention-menu');
    const menuOpen = menu && !menu.classList.contains('hidden');
    if (menuOpen && e.key === 'Escape') {
      e.preventDefault();
      menu.classList.add('hidden');
      menu.innerHTML = '';
    } else if (menuOpen && (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey))) {
      const firstItem = menu.querySelector('.mention-menu-item');
      if (firstItem) {
        e.preventDefault();
        insertMentionIntoComment(firstItem.dataset.name || '', true);
      }
    } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      document.querySelector('[data-action="post-comment"]')?.click();
    }
  }
});

document.addEventListener('paste', async (e) => {
  const items = Array.from(e.clipboardData?.items || []);
  const imageItem = items.find((it) => typeof it.type === 'string' && it.type.startsWith('image/'));
  if (!imageItem) return;
  const inIssueModal = Boolean(document.getElementById('issue-desc'));
  const inBeerModal = Boolean(document.getElementById('beer-name'));
  if (!inIssueModal && !inBeerModal) return;
  const file = imageItem.getAsFile();
  if (!file) return;
  e.preventDefault();
  try {
    const prepared = await prepareMealPhotoUpload(file);
    if (inIssueModal) {
      state.pendingIssueScreenshot = prepared;
      renderIssueScreenshotPreview(prepared);
      toast('Screenshot attached');
    } else {
      state.pendingBeerPhoto = prepared;
      renderBeerPhotoPreview(prepared);
      toast('Photo attached');
    }
  } catch (err) {
    toast(err.message || 'Could not read that image');
  }
});

document.addEventListener('change', async (e) => {
  if (e.target.id === 'places-sort') {
    state.placesSort = e.target.value;
    state.placesPage = 1;
    render();
  } else if (e.target.id === 'beer-crew-filter') {
    state.beersUser = e.target.value;
    await loadBeers();
  } else if (e.target.id === 'beer-sort') {
    state.beersSort = e.target.value;
    await loadBeers();
  } else if (e.target.id === 'sellout-dinner-select') {
    state.selloutModalDinnerId = Number(e.target.value);
    renderSelloutModalBody();
  } else if (e.target.id === 'photo-file-input') {
    const file = e.target.files?.[0];
    const submitBtn = document.getElementById('photo-submit-btn');
    const previewEl = document.getElementById('photo-preview-wrap');
    if (!file) return;
    if (submitBtn) submitBtn.disabled = true;
    if (previewEl) {
      previewEl.innerHTML = '<div style="font-size:13px;color:var(--muted);">Preparing photo…</div>';
    }
    try {
      const prepared = await prepareMealPhotoUpload(file);
      state.pendingPhotoUpload = prepared;
      renderPhotoPreviewBox('photo-preview-wrap', prepared);
      if (submitBtn) submitBtn.disabled = false;
    } catch (err) {
      state.pendingPhotoUpload = null;
      renderPhotoPreviewBox('photo-preview-wrap', null);
      toast(err.message || 'Could not process image');
    }
  } else if (e.target.id === 'beer-photo-input') {
    const file = e.target.files?.[0];
    const previewEl = document.getElementById('beer-photo-preview');
    if (!file) return;
    if (previewEl) previewEl.innerHTML = '<div style="font-size:12px;color:var(--muted);">Preparing photo…</div>';
    try {
      const prepared = await prepareMealPhotoUpload(file);
      state.pendingBeerPhoto = prepared;
      renderBeerPhotoPreview(prepared);
    } catch (err) {
      state.pendingBeerPhoto = null;
      renderBeerPhotoPreview(null);
      toast(err.message || 'Could not process image');
    }
  } else if (e.target.id === 'issue-screenshot-input') {
    const file = e.target.files?.[0];
    const previewEl = document.getElementById('issue-screenshot-preview');
    if (!file) return;
    if (previewEl) previewEl.innerHTML = '<div style="font-size:12px;color:var(--muted);">Preparing screenshot…</div>';
    try {
      const prepared = await prepareMealPhotoUpload(file);
      state.pendingIssueScreenshot = prepared;
      renderIssueScreenshotPreview(prepared);
    } catch (err) {
      state.pendingIssueScreenshot = null;
      renderIssueScreenshotPreview(null);
      toast(err.message || 'Could not process that screenshot');
    }
  } else if (e.target.id === 'modal-photo-input') {
    const file = e.target.files?.[0];
    const previewEl = document.getElementById('modal-photo-preview');
    const extraEl = document.getElementById('modal-photo-extra');
    if (!file) return;
    if (previewEl) {
      previewEl.innerHTML = '<div style="font-size:12px;color:var(--muted);">Preparing photo…</div>';
    }
    try {
      const prepared = await prepareMealPhotoUpload(file);
      state.pendingModalPhoto = prepared;
      renderPhotoPreviewBox('modal-photo-preview', prepared);
      if (extraEl) extraEl.classList.remove('hidden');
    } catch (err) {
      state.pendingModalPhoto = null;
      renderPhotoPreviewBox('modal-photo-preview', null);
      if (extraEl) extraEl.classList.add('hidden');
      toast(err.message || 'Could not process image');
    }
  } else if (e.target.id === 'rot-apply-upcoming') {
    state.rotationApplyUpcoming = e.target.checked;
  } else if (e.target.dataset.pref) {
    const key = e.target.dataset.pref;
    await api('/api/user/prefs', { method: 'PATCH', body: JSON.stringify({ [key]: e.target.checked }) });
    state.bootstrap.user[key] = e.target.checked;
    toast('Preferences saved');
  }
});

document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible') return;
  if (!state.bootstrap || Date.now() - (state.lastBootstrapAt || 0) < 60000) return;
  try {
    await refreshBootstrap();
    const backdrop = document.getElementById('modal-backdrop');
    if (
      backdrop?.classList.contains('hidden') &&
      state.bootstrap?.user?.walkthrough_seen &&
      hasUnseenWhatsNew()
    ) {
      openWhatsNewModal({ auto: true });
    }
  } catch {}
});

async function boot() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
  const params = new URLSearchParams(window.location.search);
  const rsvpParam = (params.get('rsvp') || '').trim().toLowerCase();
  const dinnerParam = Number(params.get('dinner') || 0);
  const hasAutoRsvp = ['in', 'out', 'late'].includes(rsvpParam);

  try {
    await refreshBootstrap();

    if (hasAutoRsvp) {
      window.history.replaceState({}, '', `${window.location.pathname}${window.location.hash || ''}`);
      const targetDinnerId =
        Number.isInteger(dinnerParam) && dinnerParam > 0
          ? dinnerParam
          : state.bootstrap?.thisWeek?.dinner?.id;
      if (targetDinnerId) {
        try {
          await api('/api/week/rsvp', {
            method: 'POST',
            body: JSON.stringify({
              dinnerId: targetDinnerId,
              status: rsvpParam,
              ...(rsvpParam === 'late' ? { etaMinutes: 15 } : {}),
            }),
          });
          state.tab = 'week';
          await refreshBootstrap();
          toast(
            rsvpParam === 'in'
              ? 'RSVP recorded: You’re in!'
              : rsvpParam === 'late'
                ? 'RSVP recorded: Running 15m late'
                : 'RSVP recorded: Can’t make it',
          );
        } catch (rsvpErr) {
          toast(rsvpErr.message || 'Could not record RSVP');
        }
      }
      return;
    }

    if (state.bootstrap?.user && !state.bootstrap.user.walkthrough_seen) {
      showWalkthrough(0);
    } else if (hasUnseenWhatsNew()) {
      openWhatsNewModal({ auto: true });
    }
  } catch (err) {
    syncUserHeader(null);
    document.getElementById('main-content').innerHTML = `
      <div class="card">
        <h2>Could not load Man Night</h2>
        <p class="hero-sub">${esc(err.message)}</p>
      </div>
    `;
  }
}

boot();
