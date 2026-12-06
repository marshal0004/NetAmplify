// NetAmplify Web — platform best-posting-times reference data (Dialog #2).
//
// Source of truth for the manual scheduling reference table. The engagement
// windows below are the standard best-practice times used across the industry
// (user-supplied table, cross-checked against public 2025/2026 engagement
// studies). They are GUIDANCE for the user, not enforced constraints.
//
// Only platforms NetAmplify can actually publish to appear here — Dialog #2
// filters by the user's selected platforms. Platform keys mirror the backend
// Platform enum (see apps/web/src/lib/platforms.ts).

/** Best-practice posting window for one platform. */
export interface PlatformBestTime {
  /** Backend Platform enum value this guidance applies to. */
  platform: string;
  /** Display name. */
  name: string;
  /** Best days of the week (display form, e.g. "Tue–Thu"). */
  bestDays: string;
  /** Best times of day (display form, local timezone, e.g. "12–2 PM & 6–8 PM"). */
  bestTimes: string;
  /** The single highest-engagement slot. */
  peakWindow: string;
  /** Machine-readable peak slot: JS day-of-week (0=Sun…6=Sat) + hour (24h, local). */
  peak: { day: number; hour: number };
}

/**
 * The best-times table. Values for Instagram/Facebook/YouTube/LinkedIn/X/
 * Threads/Telegram come from the user-supplied engagement table; Dev.to comes
 * from the data-backed dev.to timing analyses (weekday-midday UTC band,
 * reactions peak ~Tue 12:00 UTC — dev.to/daolf 40k-article heatmap +
 * marcnev.in study); Discord from community engagement studies (weekday
 * evenings, when members are off work/school).
 */
export const PLATFORM_BEST_TIMES: PlatformBestTime[] = [
  {
    platform: 'INSTAGRAM',
    name: 'Instagram',
    bestDays: 'Tue–Thu',
    bestTimes: '12–2 PM & 6–8 PM',
    peakWindow: 'Thu 9 AM',
    peak: { day: 4, hour: 9 },
  },
  {
    platform: 'FACEBOOK',
    name: 'Facebook',
    bestDays: 'Tue–Thu',
    bestTimes: '9 AM–1 PM',
    peakWindow: 'Wed 9 AM',
    peak: { day: 3, hour: 9 },
  },
  {
    platform: 'YOUTUBE',
    name: 'YouTube',
    bestDays: 'Sun, Mon, Tue',
    bestTimes: '8–11 AM',
    peakWindow: 'Sun 10 AM',
    peak: { day: 0, hour: 10 },
  },
  {
    platform: 'LINKEDIN',
    name: 'LinkedIn',
    bestDays: 'Tue–Thu',
    bestTimes: '11 AM–5 PM',
    peakWindow: 'Wed 4 PM',
    peak: { day: 3, hour: 16 },
  },
  {
    platform: 'TWITTER',
    name: 'X (Twitter)',
    bestDays: 'Tue–Thu',
    bestTimes: '9–11 AM',
    peakWindow: 'Wed 9 AM',
    peak: { day: 3, hour: 9 },
  },
  {
    platform: 'TWITTER_COOKIE',
    name: 'X (Twitter)',
    bestDays: 'Tue–Thu',
    bestTimes: '9–11 AM',
    peakWindow: 'Wed 9 AM',
    peak: { day: 3, hour: 9 },
  },
  {
    platform: 'THREADS',
    name: 'Threads',
    bestDays: 'Tue–Thu',
    bestTimes: '7 AM–12 PM',
    peakWindow: 'Thu 9 AM',
    peak: { day: 4, hour: 9 },
  },
  {
    platform: 'TELEGRAM',
    name: 'Telegram',
    bestDays: 'Mon–Fri',
    bestTimes: '1–4 PM & 6–10 PM',
    peakWindow: 'Tue 2 PM',
    peak: { day: 2, hour: 14 },
  },
  {
    platform: 'DEVTO',
    name: 'Dev.to',
    bestDays: 'Mon–Wed',
    bestTimes: '11 AM–2 PM (UTC midday band)',
    peakWindow: 'Tue 12 PM UTC',
    peak: { day: 2, hour: 12 },
  },
  {
    platform: 'DISCORD',
    name: 'Discord',
    bestDays: 'Tue–Thu',
    bestTimes: '6–8 PM (evenings)',
    peakWindow: 'Wed 7 PM',
    peak: { day: 3, hour: 19 },
  },
];

/**
 * The "Best For All" slot — the single cross-platform time to offer when a
 * post fans out to MULTIPLE platforms at once and the user must pick ONE
 * schedule time that works reasonably for every selected platform.
 *
 * Grounded in published cross-platform research, not invented:
 *  - Sprout Social 2026 engagement study (~2B engagements, ~307k profiles,
 *    Nov 2025–Feb 2026): the overall best times across ALL platforms combined
 *    are Tuesdays and Wednesdays 12–6 PM local; midweek is the strongest band
 *    and Sunday the worst.
 *    https://sproutsocial.com/insights/best-times-to-post-on-social-media
 *  - Buffer 2026 study (52M+ posts) independently finds Wednesday the
 *    strongest day across most platforms it tracks.
 *    https://buffer.com/resources/best-time-to-post-social-media
 *
 * Wed 12 PM (noon, local) sits inside Sprout's all-platform window (12–6 PM),
 * inside LinkedIn's Tue–Thu 11 AM–5 PM band, within ~3h of the X / Facebook /
 * Threads morning peaks, one hour before Telegram's 1–4 PM band, and lands on
 * the per-platform peak DAY (Wednesday) shared by Facebook, X, LinkedIn and
 * Discord. It is guidance — single-platform posts still get better results
 * from that platform's own peak slot, so this row only shows for 2+ platforms.
 */
export const BEST_FOR_ALL: PlatformBestTime = {
  platform: '_ALL',
  name: 'Best for all',
  bestDays: 'Tue–Wed',
  bestTimes: '12–6 PM',
  peakWindow: 'Wed 12 PM',
  peak: { day: 3, hour: 12 },
};

/**
 * Compute the NEXT occurrence of a peak slot (day-of-week + hour, local
 * time) strictly in the future. If today is that day-of-week and the hour
 * has not passed yet, today is used; otherwise the following week's slot.
 *
 * Pure date math — no timezone gymnastics: day/hour are interpreted in the
 * USER'S local timezone (the same frame the datetime-local picker uses).
 */
export function nextPeakDate(day: number, hour: number, from: Date = new Date()): Date {
  const result = new Date(from);
  result.setSeconds(0, 0);
  result.setHours(hour, 0, 0);
  const deltaDays = (day - result.getDay() + 7) % 7;
  result.setDate(result.getDate() + deltaDays);
  // A slot <5 minutes in the future is effectively now — roll to next week
  // so the scheduled post isn't immediately "in the past" at publish time.
  if (result.getTime() < from.getTime() + 5 * 60_000) {
    result.setDate(result.getDate() + 7);
  }
  return result;
}

/** datetime-local input value (YYYY-MM-DDTHH:mm, local) for a Date. */
export function toDatetimeLocal(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}`
  );
}
