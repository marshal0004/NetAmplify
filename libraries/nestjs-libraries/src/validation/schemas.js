"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ANALYTICS_REFRESH_SCHEMA = exports.API_KEY_CREATE_SCHEMA = exports.EMAIL_NOTIFICATIONS_SCHEMA = exports.TIMEZONE_SCHEMA = exports.POST_RESCHEDULE_SCHEMA = exports.POSTCARD_TAG_ATTACH_SCHEMA = exports.TAG_UPDATE_SCHEMA = exports.TAG_CREATE_SCHEMA = exports.TAG_COLOR_SCHEMA = exports.TAG_NAME_SCHEMA = exports.CONNECT_TWITTER_COOKIE_SCHEMA = exports.CONNECT_BLUESKY_SCHEMA = exports.CONNECT_TELEGRAM_SCHEMA = exports.CONNECT_DISCORD_SCHEMA = exports.CONNECT_DEVTO_SCHEMA = exports.GENERATE_AI_CONTENT_SCHEMA = exports.PUBLISH_SCHEMA = exports.PLATFORM_SCHEMA = exports.POSTCARD_UPDATE_SCHEMA = exports.POSTCARD_CREATE_SCHEMA = exports.PROFILE_UPDATE_SCHEMA = exports.RESET_CONFIRM_SCHEMA = exports.RESET_REQUEST_SCHEMA = exports.LOGIN_SCHEMA = exports.SIGNUP_SCHEMA = exports.NAME_SCHEMA = exports.PASSWORD_SCHEMA = exports.EMAIL_SCHEMA = void 0;
exports.isTimezone = isTimezone;
const zod_1 = require("zod");
exports.EMAIL_SCHEMA = zod_1.z
    .string()
    .min(1, 'Email is required')
    .max(254, 'Email is too long')
    .transform((s) => s.trim().toLowerCase())
    .pipe(zod_1.z.string().min(1, 'Email is required').email('Invalid email format'));
exports.PASSWORD_SCHEMA = zod_1.z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password is too long (max 128 chars)')
    .regex(/[a-z]/, 'Password must contain at least one lowercase letter')
    .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
    .regex(/[0-9]/, 'Password must contain at least one digit');
exports.NAME_SCHEMA = zod_1.z
    .string()
    .min(1, 'Name is required')
    .max(100, 'Name is too long (max 100 chars)')
    .transform((s) => s.trim());
exports.SIGNUP_SCHEMA = zod_1.z.object({
    email: exports.EMAIL_SCHEMA,
    password: exports.PASSWORD_SCHEMA,
    name: exports.NAME_SCHEMA,
});
exports.LOGIN_SCHEMA = zod_1.z.object({
    email: exports.EMAIL_SCHEMA,
    password: zod_1.z.string().min(1, 'Password is required').max(128),
});
exports.RESET_REQUEST_SCHEMA = zod_1.z.object({
    email: exports.EMAIL_SCHEMA,
});
exports.RESET_CONFIRM_SCHEMA = zod_1.z.object({
    token: zod_1.z.string().min(1, 'Token is required').max(256, 'Token is invalid'),
    newPassword: exports.PASSWORD_SCHEMA,
});
const URL_SCHEMA = zod_1.z
    .string()
    .max(500, 'URL is too long')
    .url('Invalid URL format')
    .or(zod_1.z.literal(''))
    .optional();
const MEDIA_URL_SCHEMA = zod_1.z
    .string()
    .max(500, 'URL is too long')
    .refine((s) => s === '' || s.startsWith('/') || /^https?:\/\//i.test(s), 'Must be a URL (https://...) or a relative path (/uploads/...)')
    .optional();
exports.PROFILE_UPDATE_SCHEMA = zod_1.z.object({
    name: exports.NAME_SCHEMA.optional(),
    headline: zod_1.z
        .string()
        .max(140, 'Headline must be ≤140 chars')
        .optional(),
    college: zod_1.z.string().max(200, 'College name too long').optional(),
    graduationYear: zod_1.z
        .number()
        .int('Graduation year must be an integer')
        .min(2015, 'Graduation year must be ≥2015')
        .max(2035, 'Graduation year must be ≤2035')
        .optional(),
    githubUrl: URL_SCHEMA,
    portfolioUrl: URL_SCHEMA,
    bio: zod_1.z.string().max(500, 'Bio must be ≤500 chars').optional(),
});
exports.POSTCARD_CREATE_SCHEMA = zod_1.z.object({
    title: zod_1.z
        .string()
        .min(1, 'Title is required')
        .max(120, 'Title must be ≤120 chars'),
    summary: zod_1.z
        .string()
        .min(1, 'Summary is required')
        .max(200, 'Summary must be ≤200 chars'),
    description: zod_1.z
        .string()
        .min(1, 'Description is required')
        .max(5000, 'Description must be ≤5000 chars'),
    techStack: zod_1.z
        .array(zod_1.z.string().min(1).max(50))
        .max(10, 'Maximum 10 tech tags allowed')
        .default([]),
    repoUrl: URL_SCHEMA,
    liveUrl: URL_SCHEMA,
    imageUrl: MEDIA_URL_SCHEMA,
    mediaUrls: zod_1.z
        .array(MEDIA_URL_SCHEMA)
        .max(10, 'Maximum 10 media items per PostCard')
        .default([]),
});
exports.POSTCARD_UPDATE_SCHEMA = exports.POSTCARD_CREATE_SCHEMA.partial();
exports.PLATFORM_SCHEMA = zod_1.z.enum([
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
exports.PUBLISH_SCHEMA = zod_1.z.object({
    platforms: zod_1.z
        .array(zod_1.z.object({
        platform: exports.PLATFORM_SCHEMA,
        options: zod_1.z.record(zod_1.z.string(), zod_1.z.unknown()).optional(),
        aiContent: zod_1.z
            .object({
            title: zod_1.z.string().max(120).optional(),
            body: zod_1.z.string().max(10000),
            tags: zod_1.z.array(zod_1.z.string().max(50)).max(20).optional(),
        })
            .optional(),
    }))
        .min(1, 'Select at least one platform')
        .max(8, 'Maximum 8 platforms per publish'),
    requestId: zod_1.z
        .string()
        .min(1, 'requestId is required for idempotency')
        .max(128, 'requestId too long')
        .optional(),
    scheduledAt: zod_1.z
        .string()
        .datetime()
        .optional()
        .refine((val) => !val || new Date(val).getTime() > Date.now(), 'scheduledAt must be in the future'),
});
exports.GENERATE_AI_CONTENT_SCHEMA = zod_1.z.object({
    platforms: zod_1.z
        .array(exports.PLATFORM_SCHEMA)
        .min(1, 'Select at least one platform')
        .max(8, 'Maximum 8 platforms'),
});
exports.CONNECT_DEVTO_SCHEMA = zod_1.z.object({
    apiKey: zod_1.z.string().min(1, 'API key is required').max(256),
});
exports.CONNECT_DISCORD_SCHEMA = zod_1.z.object({
    webhookUrl: zod_1.z
        .string()
        .min(1, 'Webhook URL is required')
        .max(500, 'Webhook URL too long')
        .url('Invalid URL format')
        .regex(/^https:\/\/(?:discord\.com|ptb\.discordapp\.com)\/api\/webhooks\/\d+\/[\w-]+$/, 'Not a valid Discord webhook URL'),
});
exports.CONNECT_TELEGRAM_SCHEMA = zod_1.z.object({
    botToken: zod_1.z
        .string()
        .min(1, 'Bot token is required')
        .max(256)
        .regex(/^\d+:[\w-]+$/, 'Not a valid Telegram bot token'),
    channel: zod_1.z
        .string()
        .min(1, 'Channel is required')
        .max(200)
        .regex(/^@?[\w\d_]+$/, 'Channel must be a @username or channel id'),
});
exports.CONNECT_BLUESKY_SCHEMA = zod_1.z.object({
    handle: zod_1.z
        .string()
        .trim()
        .transform((h) => h.replace(/^@+/, '').toLowerCase())
        .pipe(zod_1.z
        .string()
        .min(1, 'Handle is required')
        .max(200)
        .regex(/^[\w.\-]+(\.bsky\.social)?$/, 'Invalid Bluesky handle (e.g. jane.bsky.social)')),
    appPassword: zod_1.z
        .string()
        .trim()
        .transform((p) => p.toLowerCase())
        .pipe(zod_1.z
        .string()
        .min(1, 'App password is required')
        .max(256)
        .regex(/^[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}$/, 'App password should be in xxxx-xxxx-xxxx-xxxx format (lowercase alphanumeric)')),
});
exports.CONNECT_TWITTER_COOKIE_SCHEMA = zod_1.z.object({
    authToken: zod_1.z
        .string()
        .min(40, 'auth_token must be a 40-char hex string')
        .max(40, 'auth_token must be a 40-char hex string')
        .regex(/^[a-f0-9]{40}$/i, 'auth_token must be 40 hex chars (0-9, a-f)'),
    ct0: zod_1.z
        .string()
        .min(32, 'ct0 must be at least 32 chars')
        .max(256, 'ct0 is too long (max 256 chars)')
        .regex(/^[a-f0-9]+$/i, 'ct0 must be hex chars only (0-9, a-f)'),
});
exports.TAG_NAME_SCHEMA = zod_1.z
    .string()
    .min(1, 'Name is required')
    .max(50, 'Name must be ≤50 chars')
    .transform((s) => s.trim());
exports.TAG_COLOR_SCHEMA = zod_1.z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Color must be a hex value like "#1DA1F2"');
exports.TAG_CREATE_SCHEMA = zod_1.z.object({
    name: exports.TAG_NAME_SCHEMA,
    color: exports.TAG_COLOR_SCHEMA,
});
exports.TAG_UPDATE_SCHEMA = zod_1.z.object({
    name: exports.TAG_NAME_SCHEMA.optional(),
    color: exports.TAG_COLOR_SCHEMA.optional(),
});
exports.POSTCARD_TAG_ATTACH_SCHEMA = zod_1.z.object({
    tagId: zod_1.z
        .string()
        .min(1, 'tagId is required')
        .max(64, 'tagId is too long'),
});
exports.POST_RESCHEDULE_SCHEMA = zod_1.z.object({
    scheduledAt: zod_1.z
        .string()
        .datetime()
        .refine((val) => new Date(val).getTime() > Date.now(), 'scheduledAt must be in the future'),
});
function isTimezone(tz) {
    try {
        new Intl.DateTimeFormat('en-US', { timeZone: tz });
        return true;
    }
    catch (_a) {
        return false;
    }
}
exports.TIMEZONE_SCHEMA = zod_1.z.object({
    timezoneName: zod_1.z
        .string()
        .refine(isTimezone, 'Unknown timezone — expected an IANA name like "Asia/Kolkata"')
        .nullable(),
});
exports.EMAIL_NOTIFICATIONS_SCHEMA = zod_1.z.object({
    sendSuccessEmails: zod_1.z.boolean().optional(),
    sendFailureEmails: zod_1.z.boolean().optional(),
});
exports.API_KEY_CREATE_SCHEMA = zod_1.z.object({
    name: zod_1.z.string().trim().min(1, 'name is required').max(100, 'name is too long'),
});
exports.ANALYTICS_REFRESH_SCHEMA = zod_1.z.object({
    postId: zod_1.z.string().min(1, 'postId is required').max(64, 'postId is too long'),
});
//# sourceMappingURL=schemas.js.map