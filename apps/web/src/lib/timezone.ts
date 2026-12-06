// /home/z/my-project/netamplify-app/apps/web/src/lib/timezone.ts
// NetAmplify Web — user-timezone helpers.
//
// Ported from postiz apps/frontend/src/components/layout/set.timezone.tsx
// (the storage/application core: browserTimezone, isTimezone, getTimezone,
// setUserTimezone — lines 270-333). Postiz's full 352-line dayjs zoned
// plugin is NOT ported: NetAmplify instead sets dayjs's default timezone
// (dayjs/plugin/timezone + utc — the same DST-correct primitives, less
// custom code), so every dayjs() render follows the user's saved IANA zone.
//
// Storage: localStorage 'timezoneName' (postiz STORAGE_KEY) as the render
// cache + POST /api/user/timezone as the source of truth (the bootstrapper
// re-applies the server value on every /api/auth/me load).

/** postiz STORAGE_KEY — the localStorage cache of the chosen IANA zone. */
const STORAGE_KEY = 'timezoneName';

/** postiz browserTimezone — the machine's IANA zone. */
export const browserTimezone = (): string =>
  Intl.DateTimeFormat().resolvedOptions().timeZone;

/** postiz isTimezone — an IANA-name validity probe via Intl. */
export const isTimezone = (timezone: string): boolean => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
};

let userTimezone: string | null = null;

/** Apply a saved zone to the render pipeline (postiz applyTimezone). */
const applyTimezone = (timezone?: string | null): void => {
  userTimezone = timezone && isTimezone(timezone) ? timezone : null;
};

/**
 * The zone every date should render in: the user's saved zone, else the
 * browser's (postiz getTimezone).
 */
export const getTimezone = (): string => userTimezone ?? browserTimezone();

/**
 * Set the active zone: seeds the module state and the localStorage cache.
 * Passing null/undefined resets to the browser zone (postiz semantics).
 * NOTE: this does NOT re-seat dayjs — callers that render dates (calendar,
 * drawer) apply `dayjs.tz.setDefault(getTimezone())` themselves after
 * loading the dayjs timezone plugin (see calendar.tsx).
 */
export const setUserTimezone = (timezone?: string | null): void => {
  applyTimezone(timezone);
  try {
    if (timezone) localStorage.setItem(STORAGE_KEY, timezone);
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // localStorage unavailable (SSR / privacy mode) — in-memory only
  }
};

/**
 * Bootstrap from the server's persisted value (postiz layout.component.tsx
 * `setUserTimezone(data?.timezoneName)`): called after GET /api/auth/me.
 * Falls back to the localStorage cache when the server has no setting.
 */
export const bootstrapUserTimezone = (
  timezoneName?: string | null,
): void => {
  let cached: string | null = null;
  try {
    cached = localStorage.getItem(STORAGE_KEY);
  } catch {
    cached = null;
  }
  setUserTimezone(timezoneName ?? cached);
};
