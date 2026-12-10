import { z } from 'zod';
export declare const EMAIL_SCHEMA: z.ZodPipeline<z.ZodEffects<z.ZodString, string, string>, z.ZodString>;
export declare const PASSWORD_SCHEMA: z.ZodString;
export declare const NAME_SCHEMA: z.ZodEffects<z.ZodString, string, string>;
export declare const SIGNUP_SCHEMA: z.ZodObject<{
    email: z.ZodPipeline<z.ZodEffects<z.ZodString, string, string>, z.ZodString>;
    password: z.ZodString;
    name: z.ZodEffects<z.ZodString, string, string>;
}, "strip", z.ZodTypeAny, {
    name?: string;
    email?: string;
    password?: string;
}, {
    name?: string;
    email?: string;
    password?: string;
}>;
export declare const LOGIN_SCHEMA: z.ZodObject<{
    email: z.ZodPipeline<z.ZodEffects<z.ZodString, string, string>, z.ZodString>;
    password: z.ZodString;
}, "strip", z.ZodTypeAny, {
    email?: string;
    password?: string;
}, {
    email?: string;
    password?: string;
}>;
export declare const RESET_REQUEST_SCHEMA: z.ZodObject<{
    email: z.ZodPipeline<z.ZodEffects<z.ZodString, string, string>, z.ZodString>;
}, "strip", z.ZodTypeAny, {
    email?: string;
}, {
    email?: string;
}>;
export declare const RESET_CONFIRM_SCHEMA: z.ZodObject<{
    token: z.ZodString;
    newPassword: z.ZodString;
}, "strip", z.ZodTypeAny, {
    token?: string;
    newPassword?: string;
}, {
    token?: string;
    newPassword?: string;
}>;
export declare const PROFILE_UPDATE_SCHEMA: z.ZodObject<{
    name: z.ZodOptional<z.ZodEffects<z.ZodString, string, string>>;
    headline: z.ZodOptional<z.ZodString>;
    college: z.ZodOptional<z.ZodString>;
    graduationYear: z.ZodOptional<z.ZodNumber>;
    githubUrl: z.ZodOptional<z.ZodUnion<[z.ZodString, z.ZodLiteral<"">]>>;
    portfolioUrl: z.ZodOptional<z.ZodUnion<[z.ZodString, z.ZodLiteral<"">]>>;
    bio: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    name?: string;
    headline?: string;
    college?: string;
    graduationYear?: number;
    githubUrl?: string;
    portfolioUrl?: string;
    bio?: string;
}, {
    name?: string;
    headline?: string;
    college?: string;
    graduationYear?: number;
    githubUrl?: string;
    portfolioUrl?: string;
    bio?: string;
}>;
export declare const POSTCARD_CREATE_SCHEMA: z.ZodObject<{
    title: z.ZodString;
    summary: z.ZodString;
    description: z.ZodString;
    techStack: z.ZodDefault<z.ZodArray<z.ZodString, "many">>;
    repoUrl: z.ZodOptional<z.ZodUnion<[z.ZodString, z.ZodLiteral<"">]>>;
    liveUrl: z.ZodOptional<z.ZodUnion<[z.ZodString, z.ZodLiteral<"">]>>;
    imageUrl: z.ZodOptional<z.ZodEffects<z.ZodString, string, string>>;
    mediaUrls: z.ZodDefault<z.ZodArray<z.ZodOptional<z.ZodEffects<z.ZodString, string, string>>, "many">>;
}, "strip", z.ZodTypeAny, {
    summary?: string;
    title?: string;
    description?: string;
    techStack?: string[];
    repoUrl?: string;
    liveUrl?: string;
    imageUrl?: string;
    mediaUrls?: string[];
}, {
    summary?: string;
    title?: string;
    description?: string;
    techStack?: string[];
    repoUrl?: string;
    liveUrl?: string;
    imageUrl?: string;
    mediaUrls?: string[];
}>;
export declare const POSTCARD_UPDATE_SCHEMA: z.ZodObject<{
    title: z.ZodOptional<z.ZodString>;
    summary: z.ZodOptional<z.ZodString>;
    description: z.ZodOptional<z.ZodString>;
    techStack: z.ZodOptional<z.ZodDefault<z.ZodArray<z.ZodString, "many">>>;
    repoUrl: z.ZodOptional<z.ZodOptional<z.ZodUnion<[z.ZodString, z.ZodLiteral<"">]>>>;
    liveUrl: z.ZodOptional<z.ZodOptional<z.ZodUnion<[z.ZodString, z.ZodLiteral<"">]>>>;
    imageUrl: z.ZodOptional<z.ZodOptional<z.ZodEffects<z.ZodString, string, string>>>;
    mediaUrls: z.ZodOptional<z.ZodDefault<z.ZodArray<z.ZodOptional<z.ZodEffects<z.ZodString, string, string>>, "many">>>;
}, "strip", z.ZodTypeAny, {
    summary?: string;
    title?: string;
    description?: string;
    techStack?: string[];
    repoUrl?: string;
    liveUrl?: string;
    imageUrl?: string;
    mediaUrls?: string[];
}, {
    summary?: string;
    title?: string;
    description?: string;
    techStack?: string[];
    repoUrl?: string;
    liveUrl?: string;
    imageUrl?: string;
    mediaUrls?: string[];
}>;
export declare const PLATFORM_SCHEMA: z.ZodEnum<["DISCORD", "DEVTO", "TELEGRAM", "BLUESKY", "TWITTER", "LINKEDIN", "MASTODON", "WORDPRESS", "TWITTER_COOKIE", "FACEBOOK", "INSTAGRAM", "YOUTUBE", "THREADS"]>;
export declare const PUBLISH_SCHEMA: z.ZodObject<{
    platforms: z.ZodArray<z.ZodObject<{
        platform: z.ZodEnum<["DISCORD", "DEVTO", "TELEGRAM", "BLUESKY", "TWITTER", "LINKEDIN", "MASTODON", "WORDPRESS", "TWITTER_COOKIE", "FACEBOOK", "INSTAGRAM", "YOUTUBE", "THREADS"]>;
        options: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodUnknown>>;
        aiContent: z.ZodOptional<z.ZodObject<{
            title: z.ZodOptional<z.ZodString>;
            body: z.ZodString;
            tags: z.ZodOptional<z.ZodArray<z.ZodString, "many">>;
        }, "strip", z.ZodTypeAny, {
            body?: string;
            title?: string;
            tags?: string[];
        }, {
            body?: string;
            title?: string;
            tags?: string[];
        }>>;
    }, "strip", z.ZodTypeAny, {
        options?: Record<string, unknown>;
        platform?: "DISCORD" | "DEVTO" | "TELEGRAM" | "BLUESKY" | "TWITTER" | "LINKEDIN" | "MASTODON" | "WORDPRESS" | "TWITTER_COOKIE" | "FACEBOOK" | "INSTAGRAM" | "YOUTUBE" | "THREADS";
        aiContent?: {
            body?: string;
            title?: string;
            tags?: string[];
        };
    }, {
        options?: Record<string, unknown>;
        platform?: "DISCORD" | "DEVTO" | "TELEGRAM" | "BLUESKY" | "TWITTER" | "LINKEDIN" | "MASTODON" | "WORDPRESS" | "TWITTER_COOKIE" | "FACEBOOK" | "INSTAGRAM" | "YOUTUBE" | "THREADS";
        aiContent?: {
            body?: string;
            title?: string;
            tags?: string[];
        };
    }>, "many">;
    requestId: z.ZodOptional<z.ZodString>;
    scheduledAt: z.ZodEffects<z.ZodOptional<z.ZodString>, string, string>;
}, "strip", z.ZodTypeAny, {
    requestId?: string;
    scheduledAt?: string;
    platforms?: {
        options?: Record<string, unknown>;
        platform?: "DISCORD" | "DEVTO" | "TELEGRAM" | "BLUESKY" | "TWITTER" | "LINKEDIN" | "MASTODON" | "WORDPRESS" | "TWITTER_COOKIE" | "FACEBOOK" | "INSTAGRAM" | "YOUTUBE" | "THREADS";
        aiContent?: {
            body?: string;
            title?: string;
            tags?: string[];
        };
    }[];
}, {
    requestId?: string;
    scheduledAt?: string;
    platforms?: {
        options?: Record<string, unknown>;
        platform?: "DISCORD" | "DEVTO" | "TELEGRAM" | "BLUESKY" | "TWITTER" | "LINKEDIN" | "MASTODON" | "WORDPRESS" | "TWITTER_COOKIE" | "FACEBOOK" | "INSTAGRAM" | "YOUTUBE" | "THREADS";
        aiContent?: {
            body?: string;
            title?: string;
            tags?: string[];
        };
    }[];
}>;
export declare const GENERATE_AI_CONTENT_SCHEMA: z.ZodObject<{
    platforms: z.ZodArray<z.ZodEnum<["DISCORD", "DEVTO", "TELEGRAM", "BLUESKY", "TWITTER", "LINKEDIN", "MASTODON", "WORDPRESS", "TWITTER_COOKIE", "FACEBOOK", "INSTAGRAM", "YOUTUBE", "THREADS"]>, "many">;
}, "strip", z.ZodTypeAny, {
    platforms?: ("DISCORD" | "DEVTO" | "TELEGRAM" | "BLUESKY" | "TWITTER" | "LINKEDIN" | "MASTODON" | "WORDPRESS" | "TWITTER_COOKIE" | "FACEBOOK" | "INSTAGRAM" | "YOUTUBE" | "THREADS")[];
}, {
    platforms?: ("DISCORD" | "DEVTO" | "TELEGRAM" | "BLUESKY" | "TWITTER" | "LINKEDIN" | "MASTODON" | "WORDPRESS" | "TWITTER_COOKIE" | "FACEBOOK" | "INSTAGRAM" | "YOUTUBE" | "THREADS")[];
}>;
export declare const CONNECT_DEVTO_SCHEMA: z.ZodObject<{
    apiKey: z.ZodString;
}, "strip", z.ZodTypeAny, {
    apiKey?: string;
}, {
    apiKey?: string;
}>;
export declare const CONNECT_DISCORD_SCHEMA: z.ZodObject<{
    webhookUrl: z.ZodString;
}, "strip", z.ZodTypeAny, {
    webhookUrl?: string;
}, {
    webhookUrl?: string;
}>;
export declare const CONNECT_TELEGRAM_SCHEMA: z.ZodObject<{
    botToken: z.ZodString;
    channel: z.ZodString;
}, "strip", z.ZodTypeAny, {
    botToken?: string;
    channel?: string;
}, {
    botToken?: string;
    channel?: string;
}>;
export declare const CONNECT_BLUESKY_SCHEMA: z.ZodObject<{
    handle: z.ZodPipeline<z.ZodEffects<z.ZodString, string, string>, z.ZodString>;
    appPassword: z.ZodPipeline<z.ZodEffects<z.ZodString, string, string>, z.ZodString>;
}, "strip", z.ZodTypeAny, {
    handle?: string;
    appPassword?: string;
}, {
    handle?: string;
    appPassword?: string;
}>;
export declare const CONNECT_TWITTER_COOKIE_SCHEMA: z.ZodObject<{
    authToken: z.ZodString;
    ct0: z.ZodString;
}, "strip", z.ZodTypeAny, {
    authToken?: string;
    ct0?: string;
}, {
    authToken?: string;
    ct0?: string;
}>;
export declare const TAG_NAME_SCHEMA: z.ZodEffects<z.ZodString, string, string>;
export declare const TAG_COLOR_SCHEMA: z.ZodString;
export declare const TAG_CREATE_SCHEMA: z.ZodObject<{
    name: z.ZodEffects<z.ZodString, string, string>;
    color: z.ZodString;
}, "strip", z.ZodTypeAny, {
    name?: string;
    color?: string;
}, {
    name?: string;
    color?: string;
}>;
export declare const TAG_UPDATE_SCHEMA: z.ZodObject<{
    name: z.ZodOptional<z.ZodEffects<z.ZodString, string, string>>;
    color: z.ZodOptional<z.ZodString>;
}, "strip", z.ZodTypeAny, {
    name?: string;
    color?: string;
}, {
    name?: string;
    color?: string;
}>;
export declare const POSTCARD_TAG_ATTACH_SCHEMA: z.ZodObject<{
    tagId: z.ZodString;
}, "strip", z.ZodTypeAny, {
    tagId?: string;
}, {
    tagId?: string;
}>;
export declare const POST_RESCHEDULE_SCHEMA: z.ZodObject<{
    scheduledAt: z.ZodEffects<z.ZodString, string, string>;
}, "strip", z.ZodTypeAny, {
    scheduledAt?: string;
}, {
    scheduledAt?: string;
}>;
export declare function isTimezone(tz: string): boolean;
export declare const TIMEZONE_SCHEMA: z.ZodObject<{
    timezoneName: z.ZodNullable<z.ZodEffects<z.ZodString, string, string>>;
}, "strip", z.ZodTypeAny, {
    timezoneName?: string;
}, {
    timezoneName?: string;
}>;
export declare const EMAIL_NOTIFICATIONS_SCHEMA: z.ZodObject<{
    sendSuccessEmails: z.ZodOptional<z.ZodBoolean>;
    sendFailureEmails: z.ZodOptional<z.ZodBoolean>;
}, "strip", z.ZodTypeAny, {
    sendSuccessEmails?: boolean;
    sendFailureEmails?: boolean;
}, {
    sendSuccessEmails?: boolean;
    sendFailureEmails?: boolean;
}>;
export declare const API_KEY_CREATE_SCHEMA: z.ZodObject<{
    name: z.ZodString;
}, "strip", z.ZodTypeAny, {
    name?: string;
}, {
    name?: string;
}>;
export declare const ANALYTICS_REFRESH_SCHEMA: z.ZodObject<{
    postId: z.ZodString;
}, "strip", z.ZodTypeAny, {
    postId?: string;
}, {
    postId?: string;
}>;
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
