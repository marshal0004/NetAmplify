// NetAmplify Web — platform registry.
//
// THE 10 platforms NetAmplify supports. This list is EXACTLY the user's list:
//   LinkedIn, Discord, Dev.to, Telegram, Bluesky, X (Twitter), Facebook,
//   Instagram, YouTube, Threads.
// No other platform may appear anywhere in the web app.
//
// Values mirror the backend Platform enum + PLATFORM_CONFIG
// (libraries/nestjs-libraries/src/platforms/config.ts) — display names,
// char limits and media rules are copied from there, not invented.
//
// X (Twitter) is one row in the UI: the backend has two variants
// (TWITTER = OAuth, TWITTER_COOKIE = session cookies, "Auto-Capture"),
// shown as a single "X (Twitter)" connection in the Connections page.

export type PlatformId =
  | 'LINKEDIN'
  | 'DISCORD'
  | 'DEVTO'
  | 'TELEGRAM'
  | 'BLUESKY'
  | 'TWITTER'
  | 'TWITTER_COOKIE'
  | 'FACEBOOK'
  | 'INSTAGRAM'
  | 'YOUTUBE'
  | 'THREADS';

export interface PlatformInfo {
  /** backend Platform enum value */
  id: PlatformId;
  /** display name (from backend PLATFORM_CONFIG.name) */
  name: string;
  /** icon file under /icons/platforms/ (Postiz assets) */
  icon: string;
  /** how the user connects (drives the Connections page UX) */
  auth:
    | 'oauth' // LinkedIn, Facebook, Instagram, YouTube, Threads, X (OAuth)
    | 'webhook' // Discord
    | 'api_key' // Dev.to
    | 'bot_token' // Telegram
    | 'app_password' // Bluesky
    | 'cookie'; // X via session cookies (Auto-Capture)
  /** primary post field char limit (from backend PLATFORM_CONFIG.charLimit) */
  charLimit: number;
}

/** The 10 platforms, in the Connections page display order. */
export const PLATFORMS: PlatformInfo[] = [
  {
    id: 'LINKEDIN',
    name: 'LinkedIn',
    icon: 'linkedin',
    auth: 'oauth',
    charLimit: 3000,
  },
  {
    id: 'DISCORD',
    name: 'Discord',
    icon: 'discord',
    auth: 'webhook',
    charLimit: 4096,
  },
  {
    id: 'DEVTO',
    name: 'Dev.to',
    icon: 'devto',
    auth: 'api_key',
    charLimit: 70000,
  },
  {
    id: 'TELEGRAM',
    name: 'Telegram',
    icon: 'telegram',
    auth: 'bot_token',
    charLimit: 4096,
  },
  {
    id: 'BLUESKY',
    name: 'Bluesky',
    icon: 'bluesky',
    auth: 'app_password',
    charLimit: 300,
  },
  {
    id: 'TWITTER',
    name: 'X (Twitter)',
    icon: 'x',
    auth: 'oauth',
    charLimit: 280,
  },
  {
    id: 'TWITTER_COOKIE',
    name: 'X (Twitter)',
    icon: 'x',
    auth: 'cookie',
    charLimit: 280,
  },
  {
    id: 'FACEBOOK',
    name: 'Facebook',
    icon: 'facebook',
    auth: 'oauth',
    charLimit: 63206,
  },
  {
    id: 'INSTAGRAM',
    name: 'Instagram',
    icon: 'instagram',
    auth: 'oauth',
    charLimit: 2200,
  },
  {
    id: 'YOUTUBE',
    name: 'YouTube',
    icon: 'youtube',
    auth: 'oauth',
    charLimit: 100,
  },
  {
    id: 'THREADS',
    name: 'Threads',
    icon: 'threads',
    auth: 'oauth',
    charLimit: 500,
  },
];

/** Primary display row per platform (X OAuth + cookie merge to one row). */
export const PLATFORM_ROWS: PlatformInfo[] = PLATFORMS.filter(
  (p) => p.id !== 'TWITTER_COOKIE',
);

/** The icon identifier for a platform id (used by PlatformIcon). */
export function platformIcon(id: string): string {
  const found = PLATFORMS.find((p) => p.id === id);
  return found ? found.icon : 'linkedin';
}

/** Display name for a platform id (falls back to the raw id). */
export function platformName(id: string): string {
  const found = PLATFORMS.find((p) => p.id === id);
  return found ? found.name : id;
}
