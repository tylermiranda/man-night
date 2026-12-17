import type { WhatsNewEntry, WhatsNewPayload, WhatsNewViewEntry } from './types';

/**
 * Club release changelog (newest first).
 *
 * Maintenance rule: Whenever a new user-facing feature or fix is shipped,
 * prepend a new WhatsNewEntry at the top of WHATS_NEW_RELEASES. When it was
 * submitted by a crew member (idea or bug report), set creditSlug, creditName,
 * creditRole ('idea' | 'bug_report'), and issueNumber; leave those null/undefined
 * for non-crew-submitted updates.
 */
export const WHATS_NEW_RELEASES: readonly WhatsNewEntry[] = [
  {
    id: '2026-12-17-crew-comment-notifications',
    date: '2026-12-17',
    kind: 'fix',
    title: '💬 Crew Comments Notify Everyone by Default',
    summary:
      'Comments and replies on This Week now push-notify the whole crew by default (excluding yourself) so nobody misses updates like table locations or ride offers. Tag specific crew with @Name whenever you only want to ping those people.',
    creditSlug: 'tyler',
    creditName: 'Tyler',
    creditRole: 'bug_report',
    issueNumber: 33,
  },
  {
    id: '2026-12-15-rotation-manager',
    date: '2026-12-15',
    kind: 'feature',
    title: '🔄 Rotation Schedule Page, Reorder Editor & Cancel-Shift Fix',
    summary:
      'Added a dedicated Rotation view to inspect upcoming weekly hosts alongside the base queue, reorder the rotation, add or remove active members, and swap or reassign any upcoming week’s host. Also fixed the cancelled-night rotation shift bug that dropped a host off the end of the schedule (and restored Dec 29 back to Eric).',
    creditSlug: 'tyler',
    creditName: 'Tyler',
    creditRole: 'idea',
    issueNumber: 32,
  },
  {
    id: '2026-12-15-change-night',
    date: '2026-12-15',
    kind: 'feature',
    title: '📅 Switch or Adjust Dinner Night Anytime',
    summary:
      'Any crew member can now switch or lock the night (Tuesday, Wednesday, or another day that week) on this week’s or any upcoming Man Night—even before Tuesday noon when the crew agrees early. Updating the night locks the poll, updates reminders and Google Calendar in place, and notifies the crew.',
    creditSlug: 'tyler',
    creditName: 'Tyler',
    creditRole: 'bug_report',
    issueNumber: 31,
  },
  {
    id: '2026-12-14-user-avatar-loading-placeholder',
    date: '2026-12-14',
    kind: 'fix',
    title: '👤 Fixed Wrong Initial Flash on Top-Right Profile Badge',
    summary:
      'Removed the hardcoded Tyler placeholder from the initial page shell so the top-right profile badge shows a neutral loading dot until your account loads instead of flashing “T” before switching to your own initial.',
    creditSlug: 'jacob',
    creditName: 'Jacob',
    creditRole: 'bug_report',
    issueNumber: 30,
  },
  {
    id: '2026-12-05-mobile-history-places-layout',
    date: '2026-12-05',
    kind: 'fix',
    title: '📱 Fixed Cut-Off Names on Mobile History & Places',
    summary:
      'Fixed mobile layout clipping on History rows where host avatars and names overflowed off the left edge and wrapped Edit buttons, and made multi-badge Places rows wrap cleanly so restaurant names stay readable on phones.',
    creditSlug: 'tyler',
    creditName: 'Tyler',
    creditRole: 'bug_report',
    issueNumber: 29,
  },
  {
    id: '2026-11-24-comment-replies',
    date: '2026-11-24',
    kind: 'feature',
    title: '↩️ Threaded Replies on Crew Comments',
    summary:
      'Tap Reply on any comment on This Week to respond right underneath it in a clean thread—automatically push-notifying the comment author plus anyone you @tag.',
    creditSlug: 'tyler',
    creditName: 'Tyler',
    creditRole: 'idea',
    issueNumber: 28,
  },
  {
    id: '2026-11-24-proxy-crew-rsvp',
    date: '2026-11-24',
    kind: 'feature',
    title: '🙋 RSVP for Other Crew Members',
    summary:
      'Tap “RSVP for crew →” (or tap any RSVP pill) on This Week to mark another guy In, Running 15m late, Can’t make it, or Clear on their behalf—with clear “by Name” attribution.',
    creditSlug: 'tyler',
    creditName: 'Tyler',
    creditRole: 'idea',
    issueNumber: 27,
  },
  {
    id: '2026-11-24-rsvp-reminders',
    date: '2026-11-24',
    kind: 'feature',
    title: '⏰ 5:00 PM Dinner-Day RSVP Check-In (Push + Email)',
    summary:
      'Any active crew member who still hasn’t RSVP’d by 5:00 PM on dinner night now gets a quick check-in push notification with “I’m in” / “Can’t make it” actions—or an email fallback if they don’t have push enabled.',
    creditSlug: 'tyler',
    creditName: 'Tyler',
    creditRole: 'idea',
    issueNumber: 26,
  },
  {
    id: '2026-11-24-night-vote-results',
    date: '2026-11-24',
    kind: 'feature',
    title: '🗳️ Night Vote Results & Voter Breakdown',
    summary:
      'After Tuesday noon voting locks, This Week now shows the winning night tally and who voted for Tuesday, Wednesday, or Either day—complete with vote notes inline. Past app-voted dinners on History also include a clickable vote pill to expand the same breakdown.',
    creditSlug: 'tyler',
    creditName: 'Tyler',
    creditRole: 'idea',
    issueNumber: 25,
  },
  {
    id: '2026-11-22-seasonal-themes',
    date: '2026-11-22',
    kind: 'feature',
    title: '🎨 Custom Seasonal Themes (Thanksgiving, Christmas & More)',
    summary:
      'Switch between 8 custom seasonal palettes—Thanksgiving, Christmas, Halloween, Winter, St. Patrick’s, Spring, 4th of July, and Summer BBQ—plus Auto mode that automatically matches the season in both Light and Dark mode. Open Settings from your profile menu to try them anytime.',
    creditSlug: 'tyler',
    creditName: 'Tyler',
    creditRole: 'idea',
  },
  {
    id: '2026-11-22-eb-review-links',
    date: '2026-11-22',
    kind: 'feature',
    title: '📰 Wichita By E.B. Reviews & Latest Review Spotlight',
    summary:
      'Added verified Wichita By E.B. review links across active Place Polls, Tonight cards, I’m Feeling Lucky draws, and the Places map & detail view. Plus a new Latest Wichita By E.B. Review spotlight on This Week and Places, and a "Recently reviewed (E.B.)" sort.',
    creditSlug: 'tyler',
    creditName: 'Tyler',
    creditRole: 'idea',
  },
  {
    id: '2026-11-21-wichita-eb-directory-closings',
    date: '2026-11-21',
    kind: 'feature',
    title: '🍽️ Wichita By E.B. New Spots & Closings Sync',
    summary:
      'Added local Wichita restaurants from Wichita By E.B. (excluding coffee shops and food trucks) so hosts can browse Untried / New spots, draw from the new Untried pool in I’m Feeling Lucky, and add fresh openings to polls. Closed spots are automatically flagged and kept out of polls while preserving club history.',
    creditSlug: 'tyler',
    creditName: 'Tyler',
    creditRole: 'idea',
  },
  {
    id: '2026-11-19-tuesday-noon-night-lock',
    date: '2026-11-19',
    kind: 'feature',
    title: '⏰ Night Vote Extended to Tuesday Noon',
    summary:
      'Tuesday vs. Wednesday night voting now stays open until Tuesday at 12:00 PM CT (instead of locking Monday at noon). Tuesday still wins ties.',
    creditSlug: 'tyler',
    creditName: 'Tyler',
    creditRole: 'idea',
  },
  {
    id: '2026-11-18-gcal-sync-fixes',
    date: '2026-11-18',
    kind: 'fix',
    title: '📅 Reliable Google Calendar Sync',
    summary:
      'Fixed Google Calendar syncing when nights shift between Tuesday and Wednesday, when hosts pass or swap, and when places are picked in advance—updating the existing calendar invite in place instead of leaving stale events.',
    creditSlug: 'tyler',
    creditName: 'Tyler',
    creditRole: 'bug_report',
  },
  {
    id: '2026-11-18-night-comments',
    date: '2026-11-18',
    kind: 'feature',
    title: '💬 Night Comments & @Mentions',
    summary:
      'You can now drop comments right on this week’s Man Night pick and tag crew members with @Name (e.g. @Tyler). Only tagged crew members with notifications enabled receive a push alert.',
    creditSlug: 'tyler',
    creditName: 'Tyler',
    creditRole: 'idea',
    issueNumber: 23,
  },
  {
    id: '2026-11-18-extra-guest-names',
    date: '2026-11-18',
    kind: 'feature',
    title: '👥 Name Your Extra Guests',
    summary:
      'When adding extra people to your RSVP, you can now enter who you are bringing. Guest names show up on attendance chips and in the 5-minute headcount push notification.',
    creditSlug: 'tyler',
    creditName: 'Tyler',
    creditRole: 'idea',
    issueNumber: 22,
  },
  {
    id: '2026-11-18-change-time',
    date: '2026-11-18',
    kind: 'feature',
    title: '🕒 Adjustable Dinner Start Time',
    summary:
      'Any crew member can now adjust the start time on this week’s or any upcoming Man Night. Updating the time sends a crew push alert, reschedules the 30-minute and 5-minute reminders, and updates Google Calendar.',
    creditSlug: 'tyler',
    creditName: 'Tyler',
    creditRole: 'idea',
    issueNumber: 21,
  },
  {
    id: '2026-11-18-cancel-night',
    date: '2026-11-18',
    kind: 'feature',
    title: '🚫 Cancel & Restore Man Night',
    summary:
      'Any crew member can now cancel an active or upcoming Man Night with an optional reason. Cancelling keeps the host rotation order intact by moving the host turn to next week, alerts the crew via push notification, marks Google Calendar cancelled, and lets you restore the night if plans change.',
    creditSlug: 'tyler',
    creditName: 'Tyler',
    creditRole: 'idea',
    issueNumber: 20,
  },
  {
    id: '2026-11-17-both-night-voting',
    date: '2026-11-17',
    kind: 'feature',
    title: '🤝 Either Day (Can Do Both) Night Poll Voting',
    summary:
      'Crew members can now vote "Either day (can do both)" in the Tuesday vs Wednesday night poll. Selecting either day adds +1 to both Tuesday and Wednesday availability counts while maintaining Tuesday tie-breaker priority.',
    creditSlug: 'tyler',
    creditName: 'Tyler',
    creditRole: 'idea',
  },
  {
    id: '2026-11-16-top-places-poplar-fix',
    date: '2026-11-16',
    kind: 'fix',
    title: '🏆 Poplar Restored to #1 Top Place',
    summary:
      'Fixed a calendar seed parsing bug where historical visits containing generic "dinner" keywords were mistakenly assigned to Pour Haus. Poplar is now accurately crowned as the #1 all-time venue with 29 visits!',
    creditSlug: 'tyler',
    creditName: 'Tyler',
    creditRole: 'bug_report',
  },
  {
    id: '2026-11-15-future-pick-notifications',
    date: '2026-11-15',
    kind: 'fix',
    title: '📅 Clearer Future Night Notifications',
    summary:
      'Push notifications for spots picked or polled in advance now explicitly specify the future date and day, eliminating confusion with current-week dinner voting.',
    creditSlug: 'tyler',
    creditName: 'Tyler',
    creditRole: 'bug_report',
    issueNumber: 18,
  },
  {
    id: '2026-11-15-appetizers',
    date: '2026-11-15',
    kind: 'feature',
    title: '🥟 Appetizer Tracking',
    summary:
      'Keep track of appetizers alongside standout dishes across dinners, reviews, and meal photos—with dedicated appetizer fields, review badges, and restaurant favorite app callouts.',
    creditSlug: 'jacob',
    creditName: 'Jacob',
    creditRole: 'idea',
    issueNumber: 17,
  },
  {
    id: '2026-11-15-beer-cellar',
    date: '2026-11-15',
    kind: 'feature',
    title: '🍺 Beer Cellar & Crew Search',
    summary:
      'Log every beer you buy—name, brewery, style, where you got it, a 1–5 rating, tasting notes, and a photo—then search the whole crew’s cellar by beer, brewery, store, or member.',
    creditSlug: 'jacob',
    creditName: 'Jacob',
    creditRole: 'idea',
    issueNumber: 15,
  },
  {
    id: '2026-11-15-issue-feature-form',
    date: '2026-11-15',
    kind: 'fix',
    title: '📝 Faster Issue & Feature Reports',
    summary:
      'The report button now reads Issue / Feature, accepts a pasted or attached screenshot, hides the form after you submit, and the Places map frames every pin on load.',
    creditSlug: 'tyler',
    creditName: 'Tyler',
    creditRole: 'idea',
    issueNumber: 16,
  },
  {
    id: '2026-11-15-favorite-places',
    date: '2026-11-15',
    kind: 'feature',
    title: '👑 Crew Favorite Places',
    summary:
      'Check the Crew page to see each host’s all-time favorite restaurant based on how often they picked it when hosting, complete with quick links to view place details.',
    creditSlug: 'tyler',
    creditName: 'Tyler',
    creditRole: 'idea',
    issueNumber: 14,
  },
  {
    id: '2026-11-15-meal-prices',
    date: '2026-11-15',
    kind: 'feature',
    title: '💵 Meal Price & Inflation Tracking',
    summary:
      'Log what your meal cost when rating any dinner to track how restaurant prices increase across visits over the years—with price history badges, average dinner costs, and place inflation stats.',
    creditSlug: 'jacob',
    creditName: 'Jacob',
    creditRole: 'idea',
    issueNumber: 13,
  },
  {
    id: '2026-11-15-meal-pictures',
    date: '2026-11-15',
    kind: 'feature',
    title: '📷 Meal Pictures & Photo Galleries',
    summary:
      'Snap or upload pictures of what you ordered right from This Week, Last Dinner, Places, or History—with dish captions, full-screen photo galleries, and restaurant photo feeds.',
    creditSlug: 'jacob',
    creditName: 'Jacob',
    creditRole: 'idea',
    issueNumber: 12,
  },
  {
    id: '2026-11-15-whats-new',
    date: '2026-11-15',
    kind: 'feature',
    title: 'What’s New & Crew Credits',
    summary:
      'Automatically pops up when new features or fixes ship—and shouts out which member of the crew pitched the idea or reported the bug. Reopen anytime from the header or account menu.',
    creditSlug: 'tyler',
    creditName: 'Tyler',
    creditRole: 'idea',
    issueNumber: 11,
  },
  {
    id: '2026-11-15-feeling-lucky',
    date: '2026-11-15',
    kind: 'feature',
    title: '🎲 I’m Feeling Lucky Picker & Random Polls',
    summary:
      'Can’t decide where to go? Roll a single random spot or draw 3–6 places for a poll filtered by All Spots, Regulars (5+), Comeback Due, or Top Rated—skipping anything visited in the last 8 weeks.',
    creditSlug: 'tyler',
    creditName: 'Tyler',
    creditRole: 'idea',
    issueNumber: 10,
  },
  {
    id: '2026-11-15-extra-guests',
    date: '2026-11-15',
    kind: 'feature',
    title: 'Extra People (+1s) & 5-Minute Headcount Alert',
    summary:
      'Add optional extra guests right on your RSVP. The 30-minute reminder nudges everyone to log any +1s, followed by a 5-minute pre-dinner push alert with the total headcount.',
    creditSlug: 'tyler',
    creditName: 'Tyler',
    creditRole: 'idea',
    issueNumber: 9,
  },
  {
    id: '2026-11-15-places-pagination',
    date: '2026-11-15',
    kind: 'fix',
    title: 'Paginated Places Directory & Cleaner Crew Tab',
    summary:
      'Paginated the 225-restaurant directory (15 per page) for faster browsing and removed duplicate issue and notification cards from the Crew tab.',
    creditSlug: 'tyler',
    creditName: 'Tyler',
    creditRole: 'bug_report',
    issueNumber: 8,
  },
  {
    id: '2026-11-15-crowns',
    date: '2026-11-15',
    kind: 'feature',
    title: '👑 King of Hosting & Sellout Crown of Shame',
    summary:
      'Added Crew tab royalty cards crowning the all-time hosting leader alongside forward-tracked sellout stats (with optional excuses) for whoever misses the most weeks.',
    creditSlug: 'tyler',
    creditName: 'Tyler',
    creditRole: 'idea',
    issueNumber: 7,
  },
  {
    id: '2026-11-15-night-vote-reasons',
    date: '2026-11-15',
    kind: 'feature',
    title: 'Tuesday / Wednesday Vote Reasons',
    summary:
      'Add an optional note explaining why you voted Tuesday or Wednesday so the rest of the crew can see schedule constraints.',
    creditSlug: 'tyler',
    creditName: 'Tyler',
    creditRole: 'idea',
    issueNumber: 6,
  },
  {
    id: '2026-11-15-future-trophy-fix',
    date: '2026-11-15',
    kind: 'fix',
    title: 'Future Scheduled Spots Excluded from Trophy Case',
    summary:
      'Prevented upcoming scheduled dinners (like Deano’s) from showing up as the most recent stop before dinner night happens.',
    creditSlug: 'tyler',
    creditName: 'Tyler',
    creditRole: 'bug_report',
    issueNumber: 5,
  },
  {
    id: '2026-11-15-early-pick-poll',
    date: '2026-11-15',
    kind: 'feature',
    title: 'Early Host Pick & Simultaneous Place Polls',
    summary:
      'Hosts can lock a restaurant or launch a multi-place poll ahead of Monday noon while keeping the Tuesday/Wednesday night vote open alongside it.',
    creditSlug: 'tyler',
    creditName: 'Tyler',
    creditRole: 'idea',
    issueNumber: 4,
  },
  {
    id: '2026-11-14-place-reviews',
    date: '2026-11-14',
    kind: 'fix',
    title: 'Crew Dinner & Restaurant Reviews',
    summary:
      'Surfaced star ratings, standout dishes, and crew review notes across Last Dinner, Places details, and History.',
    creditSlug: 'tyler',
    creditName: 'Tyler',
    creditRole: 'bug_report',
    issueNumber: 3,
  },
  {
    id: '2026-11-14-last-dinner-box',
    date: '2026-11-14',
    kind: 'feature',
    title: 'Last Dinner Memory Refresher',
    summary:
      'Displays last week’s restaurant name, address, host, and prior stops right above the rating prompt.',
    creditSlug: 'tyler',
    creditName: 'Tyler',
    creditRole: 'idea',
    issueNumber: 2,
  },
];

export function formatCrewCreditLabel(
  entry: Pick<WhatsNewEntry, 'kind' | 'creditName' | 'creditRole'>,
): string | null {
  if (!entry.creditName) return null;
  const role = entry.creditRole ?? (entry.kind === 'fix' ? 'bug_report' : 'idea');
  return role === 'bug_report' ? `Bug report by ${entry.creditName}` : `Idea by ${entry.creditName}`;
}

export function isValidWhatsNewId(
  id: string,
  entries: readonly WhatsNewEntry[] = WHATS_NEW_RELEASES,
): boolean {
  return entries.some((e) => e.id === id);
}

export function buildWhatsNewPayload(
  seenId: string | null | undefined,
  users: Array<{ slug: string; name: string }> = [],
  entries: readonly WhatsNewEntry[] = WHATS_NEW_RELEASES,
): WhatsNewPayload {
  const latestId = entries[0]?.id ?? null;
  const cleanSeen = seenId ? seenId.trim() : null;
  const seenIdx = cleanSeen ? entries.findIndex((e) => e.id === cleanSeen) : -1;
  const unseenCount = !latestId ? 0 : seenIdx === -1 ? entries.length : seenIdx;
  const hasUnseen = unseenCount > 0;

  const viewEntries: WhatsNewViewEntry[] = entries.map((e, idx) => {
    const matched = e.creditSlug ? users.find((u) => u.slug === e.creditSlug) : undefined;
    const resolvedName = matched?.name || e.creditName || null;
    const resolvedRole = resolvedName
      ? (e.creditRole ?? (e.kind === 'fix' ? 'bug_report' : 'idea'))
      : null;
    const creditLabel = formatCrewCreditLabel({
      kind: e.kind,
      creditName: resolvedName,
      creditRole: resolvedRole,
    });
    const isNew = seenIdx === -1 ? true : idx < seenIdx;
    return {
      ...e,
      creditName: resolvedName,
      creditRole: resolvedRole,
      isNew,
      creditLabel,
    };
  });

  return {
    latestId,
    seenId: cleanSeen || null,
    hasUnseen,
    unseenCount,
    entries: viewEntries,
  };
}
