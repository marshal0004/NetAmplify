// /home/z/my-project/netamplify-app/libraries/nestjs-libraries/src/validation/schemas.ts
// NetAmplify — Zod validation schemas (single source of truth, shared by
// client forms and server routes per docs/08-CODING-STANDARDS.md).
//
// All schemas here are pure (no DB, no network, no Date.now/random) and
// unit-tested.

import { z } from 'zod';

// ============================================================================
// Auth
// ============================================================================

export const EMAIL_SCHEMA = z
  .string()
  .min(1, 'Email is required')
  .max(254, 'Email is too long')
  .transform((s) => s.trim().toLowerCase())
  .pipe(
    z.string().min(1, 'Email is required').email('Invalid email format')
  );

export const PASSWORD_SCHEMA = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password is too long (max 128 chars)')
  .regex(
    /[a-z]/,
    'Password must contain at least one lowercase letter'
  )
  .regex(
    /[A-Z]/,
    'Password must contain at least one uppercase letter'
  )
  .regex(/[0-9]/, 'Password must contain at least one digit');

export const NAME_SCHEMA = z
  .string()
  .min(1, 'Name is required')
  .max(100, 'Name is too long (max 100 chars)')
  .transform((s) => s.trim());

export const SIGNUP_SCHEMA = z.object({
  email: EMAIL_SCHEMA,
  password: PASSWORD_SCHEMA,
  name: NAME_SCHEMA,
});

export const LOGIN_SCHEMA = z.object({
  email: EMAIL_SCHEMA,
  password: z.string().min(1, 'Password is required').max(128),
});

export const RESET_REQUEST_SCHEMA = z.object({
  email: EMAIL_SCHEMA,
});

export const RESET_CONFIRM_SCHEMA = z.object({
  token: z.string().min(1, 'Token is required').max(256, 'Token is invalid'),
  newPassword: PASSWORD_SCHEMA,
});

// ============================================================================
// Profile (FR-002)
// ============================================================================

const URL_SCHEMA = z
  .string()
  .max(500, 'URL is too long')
  .url('Invalid URL format')
  .or(z.literal(''))
  .optional();

/**
 * Media URL schema — accepts BOTH relative paths ("/uploads/<filename>") AND
 * full URLs (https://...).
 *
 * The upload controller (upload.controller.ts) stores RELATIVE URLs
 * ("/uploads/<filename>") so media renders correctly on every origin the app
 * is served from — localhost:4200 (Vite dev proxy → :3000), an ngrok tunnel,
 * or a production domain. An absolute URL pinned to the host that was live at
 * upload time breaks the moment that host changes.
 *
 * A strict `z.string().url()` schema REJECTS "/uploads/abc.jpg" (no protocol/
 * host) → HTTP 400 on POST/PATCH /api/postcards every time the user uploads
 * media from their device. This was the root cause of the create-PostCard 400:
 * the upload succeeded (returned a relative URL) but the PostCard create
 * schema rejected that relative URL as "Invalid URL format".
 *
 * This schema accepts:
 *   - "" (empty — no media)
 *   - "/uploads/abc-123.jpg" (relative — the upload controller's format)
 *   - "https://cdn.example.com/img.jpg" (absolute — external CDN)
 * Only `imageUrl` uses this; `repoUrl`/`liveUrl` stay on strict URL_SCHEMA
 * (those are user-typed external links that must be real URLs).
 */
const MEDIA_URL_SCHEMA = z
  .string()
  .max(500, 'URL is too long')
  .refine(
    (s) => s === '' || s.startsWith('/') || /^https?:\/\//i.test(s),
    'Must be a URL (https://...) or a relative path (/uploads/...)',
  )
  .optional();

export const PROFILE_UPDATE_SCHEMA = z.object({
  name: NAME_SCHEMA.optional(),
  headline: z
    .string()
    .max(140, 'Headline must be ≤140 chars')
    .optional(),
  college: z.string().max(200, 'College name too long').optional(),
  graduationYear: z
    .number()
    .int('Graduation year must be an integer')
    .min(2015, 'Graduation year must be ≥2015')
    .max(2035, 'Graduation year must be ≤2035')
    .optional(),
  githubUrl: URL_SCHEMA,
  portfolioUrl: URL_SCHEMA,
  bio: z.string().max(500, 'Bio must be ≤500 chars').optional(),
});

// ============================================================================
// PostCard (FR-003)
// ============================================================================

export const POSTCARD_CREATE_SCHEMA = z.object({
  title: z
    .string()
    .min(1, 'Title is required')
    .max(120, 'Title must be ≤120 chars'),
  summary: z
    .string()
    .min(1, 'Summary is required')
    .max(200, 'Summary must be ≤200 chars'),
  description: z
    .string()
    .min(1, 'Description is required')
    .max(5000, 'Description must be ≤5000 chars'),
  // Optional since the composer rework removed the Tech stack field:
  // min(1) blocked publishing without tags. Empty array is valid — the
  // format engines already guard (wordpress: techStack.length > 0,
  // toHashtags returns [] for []). Existing cards keep their tags.
  techStack: z
    .array(z.string().min(1).max(50))
    .max(10, 'Maximum 10 tech tags allowed')
    .default([]),
  repoUrl: URL_SCHEMA,
  liveUrl: URL_SCHEMA,
  // imageUrl accepts relative paths (/uploads/...) — see MEDIA_URL_SCHEMA.
  // The upload controller stores relative URLs; a strict URL schema here was
  // what 400'd every create-with-device-upload.
  imageUrl: MEDIA_URL_SCHEMA,
  // Multi-media support: array of relative URLs (/uploads/x.jpg).
  // Each item must pass MEDIA_URL_SCHEMA (relative path or absolute URL).
  // Max 10 items (the highest platform limit — Discord allows 10 attachments).
  mediaUrls: z
    .array(MEDIA_URL_SCHEMA)
    .max(10, 'Maximum 10 media items per PostCard')
    .default([]),
});

export const POSTCARD_UPDATE_SCHEMA = POSTCARD_CREATE_SCHEMA.partial();

// ============================================================================
// Platform identifiers (for Connect Checklist + Publish)
// ============================================================================

export const PLATFORM_SCHEMA = z.enum([
  'DISCORD',
  'DEVTO',
  'TELEGRAM',
  'BLUESKY',
  'TWITTER',
  'LINKEDIN',
  'MASTODON',
  'WORDPRESS',
  'TWITTER_COOKIE',
  'FACEBOOK',
  'INSTAGRAM',
  'YOUTUBE',
  'THREADS',
]);

export const PUBLISH_SCHEMA = z.object({
  platforms: z
    .array(
      z.object({
        platform: PLATFORM_SCHEMA,
        options: z.record(z.string(), z.unknown()).optional(),
        // AI per-platform copy override (Dialog #1 → generate-ai-content).
        // When set, the publish worker uses THIS title + body + tags for the
        // target instead of the shared PostCard content. Stored on
        // PostTarget.options.aiContent so the worker can read it. title is
        // optional — "" / missing = keep the shared PostCard title.
        aiContent: z
          .object({
            title: z.string().max(120).optional(),
            body: z.string().max(10000),
            tags: z.array(z.string().max(50)).max(20).optional(),
          })
          .optional(),
      })
    )
    .min(1, 'Select at least one platform')
    .max(8, 'Maximum 8 platforms per publish'),
  requestId: z
    .string()
    .min(1, 'requestId is required for idempotency')
    .max(128, 'requestId too long')
    .optional(),
  // Optional ISO date string for scheduling. If set + in the future,
  // the BullMQ job is delayed until that time. If unset or in the past,
  // the job runs immediately (current behavior).
  scheduledAt: z
    .string()
    .datetime()
    .optional()
    .refine(
      (val) => !val || new Date(val).getTime() > Date.now(),
      'scheduledAt must be in the future',
    ),
});

// ============================================================================
// AI content generation (Dialog #1 — VLM→LLM per-platform copy)
// ============================================================================

export const GENERATE_AI_CONTENT_SCHEMA = z.object({
  // The platforms to generate copy for (enum values). The PostCard's existing
  // title/summary/description/media are read from the DB — the client only
  // sends the platform list, keeping the request body tiny.
  platforms: z
    .array(PLATFORM_SCHEMA)
    .min(1, 'Select at least one platform')
    .max(8, 'Maximum 8 platforms'),
});

// NOTE: the old SUGGEST_SCHEDULE_SCHEMA (AI-suggested scheduling via Gemini)
// was removed when Dialog #2 switched to the manual best-times reference
// table — scheduling is now fully user-driven (datetime-local picker).

// ============================================================================
// Connections (per-platform credential shapes — Connect Checklist)
// ============================================================================

export const CONNECT_DEVTO_SCHEMA = z.object({
  apiKey: z.string().min(1, 'API key is required').max(256),
});


export const CONNECT_DISCORD_SCHEMA = z.object({
  webhookUrl: z
    .string()
    .min(1, 'Webhook URL is required')
    .max(500, 'Webhook URL too long')
    .url('Invalid URL format')
    .regex(
      /^https:\/\/(?:discord\.com|ptb\.discordapp\.com)\/api\/webhooks\/\d+\/[\w-]+$/,
      'Not a valid Discord webhook URL'
    ),
});

export const CONNECT_TELEGRAM_SCHEMA = z.object({
  botToken: z
    .string()
    .min(1, 'Bot token is required')
    .max(256)
    .regex(/^\d+:[\w-]+$/, 'Not a valid Telegram bot token'),
  channel: z
    .string()
    .min(1, 'Channel is required')
    .max(200)
    .regex(/^@?[\w\d_]+$/, 'Channel must be a @username or channel id'),
});

export const CONNECT_BLUESKY_SCHEMA = z.object({
  // Normalize BEFORE validating: trim whitespace, strip a leading @ (users
  // trained on postiz's "@handle" mention format paste it here), and lowercase.
  // Without this, "@Jane.bsky.social " or an uppercased app password (some
  // password managers) is rejected at the Zod layer with "Invalid handle"
  // before Bluesky is ever contacted — even though the credentials are correct.
  // Postiz's own provider accepts /^.+$/ ; we keep a structural regex but only
  // AFTER normalization, so the user's exact paste doesn't matter.
  handle: z
    .string()
    .trim()
    .transform((h) => h.replace(/^@+/, '').toLowerCase())
    .pipe(
      z
        .string()
        .min(1, 'Handle is required')
        .max(200)
        .regex(/^[\w.\-]+(\.bsky\.social)?$/, 'Invalid Bluesky handle (e.g. jane.bsky.social)'),
    ),
  appPassword: z
    .string()
    .trim()
    .transform((p) => p.toLowerCase())
    .pipe(
      z
        .string()
        .min(1, 'App password is required')
        .max(256)
        .regex(
          /^[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}$/,
          'App password should be in xxxx-xxxx-xxxx-xxxx format (lowercase alphanumeric)',
        ),
    ),
});

// ============================================================================
// ============================================================================
//
// Per docs/01-PRD.md §6: cookie bypass for paywalled platforms. The user
// pastes their session cookies (extracted via a browser extension like
// Cookie-Editor) instead of using OAuth.

export const CONNECT_TWITTER_COOKIE_SCHEMA = z.object({
  authToken: z
    .string()
    .min(40, 'auth_token must be a 40-char hex string')
    .max(40, 'auth_token must be a 40-char hex string')
    .regex(/^[a-f0-9]{40}$/i, 'auth_token must be 40 hex chars (0-9, a-f)'),
  ct0: z
    .string()
    .min(32, 'ct0 must be at least 32 chars')
    .max(256, 'ct0 is too long (max 256 chars)')
    .regex(/^[a-f0-9]+$/i, 'ct0 must be hex chars only (0-9, a-f)'),
});

// ============================================================================
// Tags (M6 — additive)
// ============================================================================

export const TAG_NAME_SCHEMA = z
  .string()
  .min(1, 'Name is required')
  .max(50, 'Name must be ≤50 chars')
  .transform((s) => s.trim());

export const TAG_COLOR_SCHEMA = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, 'Color must be a hex value like "#1DA1F2"');

export const TAG_CREATE_SCHEMA = z.object({
  name: TAG_NAME_SCHEMA,
  color: TAG_COLOR_SCHEMA,
});

export const TAG_UPDATE_SCHEMA = z.object({
  name: TAG_NAME_SCHEMA.optional(),
  color: TAG_COLOR_SCHEMA.optional(),
});

export const POSTCARD_TAG_ATTACH_SCHEMA = z.object({
  tagId: z
    .string()
    .min(1, 'tagId is required')
    .max(64, 'tagId is too long'),
});

// ============================================================================
// Posts — reschedule (M3 additive: PATCH /api/posts/:id)
// ============================================================================

export const POST_RESCHEDULE_SCHEMA = z.object({
  // Same shape as PUBLISH_SCHEMA.scheduledAt — ISO date, must be in the
  // future. PATCH /api/posts/:id re-delays every QUEUED target job to it.
  scheduledAt: z
    .string()
    .datetime()
    .refine(
      (val) => new Date(val).getTime() > Date.now(),
      'scheduledAt must be in the future',
    ),
});

// ============================================================================
// User settings (M9 — Postiz TimezoneDto + EmailNotificationsDto pattern)
// ============================================================================

/** IANA timezone validity check — the same `Intl.DateTimeFormat` probe
 * postflare settings.ts uses server-side (lines 58-64). */
export function isTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const TIMEZONE_SCHEMA = z.object({
  // IANA name, or null to reset to the browser's timezone
  // (postiz: "empty means the browser's timezone").
  timezoneName: z
    .string()
    .refine(isTimezone, 'Unknown timezone — expected an IANA name like "Asia/Kolkata"')
    .nullable(),
});

export const EMAIL_NOTIFICATIONS_SCHEMA = z.object({
  sendSuccessEmails: z.boolean().optional(),
  sendFailureEmails: z.boolean().optional(),
});

// ============================================================================
// Developer API keys (M9 — postflare POST /keys pattern)
// ============================================================================

export const API_KEY_CREATE_SCHEMA = z.object({
  name: z.string().trim().min(1, 'name is required').max(100, 'name is too long'),
});

// ============================================================================
// Analytics (M9 — postflare analytics params)
// ============================================================================

export const ANALYTICS_REFRESH_SCHEMA = z.object({
  postId: z.string().min(1, 'postId is required').max(64, 'postId is too long'),
});


// ============================================================================
// Type exports (for use in controllers + services)
// ============================================================================

export type SignupInput = z.infer<typeof SIGNUP_SCHEMA>;
export type LoginInput = z.infer<typeof LOGIN_SCHEMA>;
export type ResetRequestInput = z.infer<typeof RESET_REQUEST_SCHEMA>;
export type ResetConfirmInput = z.infer<typeof RESET_CONFIRM_SCHEMA>;
export type ProfileUpdateInput = z.infer<typeof PROFILE_UPDATE_SCHEMA>;
export type PostCardCreateInput = z.infer<typeof POSTCARD_CREATE_SCHEMA>;
export type PostCardUpdateInput = z.infer<typeof POSTCARD_UPDATE_SCHEMA>;
export type PublishInput = z.infer<typeof PUBLISH_SCHEMA>;
export type ConnectDevtoInput = z.infer<typeof CONNECT_DEVTO_SCHEMA>;
export type ConnectDiscordInput = z.infer<typeof CONNECT_DISCORD_SCHEMA>;
export type ConnectTelegramInput = z.infer<typeof CONNECT_TELEGRAM_SCHEMA>;
export type ConnectBlueskyInput = z.infer<typeof CONNECT_BLUESKY_SCHEMA>;
export type ConnectTwitterCookieInput = z.infer<typeof CONNECT_TWITTER_COOKIE_SCHEMA>;
export type TagCreateInput = z.infer<typeof TAG_CREATE_SCHEMA>;
export type TagUpdateInput = z.infer<typeof TAG_UPDATE_SCHEMA>;
export type PostCardTagAttachInput = z.infer<typeof POSTCARD_TAG_ATTACH_SCHEMA>;
export type PostRescheduleInput = z.infer<typeof POST_RESCHEDULE_SCHEMA>;
export type GenerateAiContentInput = z.infer<typeof GENERATE_AI_CONTENT_SCHEMA>;
export type TimezoneInput = z.infer<typeof TIMEZONE_SCHEMA>;
export type EmailNotificationsInput = z.infer<typeof EMAIL_NOTIFICATIONS_SCHEMA>;
export type ApiKeyCreateInput = z.infer<typeof API_KEY_CREATE_SCHEMA>;
export type AnalyticsRefreshInput = z.infer<typeof ANALYTICS_REFRESH_SCHEMA>;
