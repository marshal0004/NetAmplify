import type { Platform } from '@prisma/client';
export interface PlatformConfig {
    platform: Platform;
    name: string;
    charLimit: number;
    rateLimitPerMinute: number | null;
    markdownSupported: boolean;
    imageSupported: boolean;
    maxImages: number;
    maxVideos: number;
    mixedMedia: boolean;
}
export declare const PLATFORM_CONFIG: Record<Platform, PlatformConfig>;
export declare const RETRY_BACKOFF_MS: readonly [10000, 60000, 300000];
export declare const MAX_RETRY_ATTEMPTS = 3;
export declare const X_MONTHLY_POST_BUDGET_DEFAULT = 450;
export declare function getXMonthlyPostBudget(): number;
export declare function currentYearMonth(now?: Date): string;
