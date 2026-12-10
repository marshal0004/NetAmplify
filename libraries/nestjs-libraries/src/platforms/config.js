"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.X_MONTHLY_POST_BUDGET_DEFAULT = exports.MAX_RETRY_ATTEMPTS = exports.RETRY_BACKOFF_MS = exports.PLATFORM_CONFIG = void 0;
exports.getXMonthlyPostBudget = getXMonthlyPostBudget;
exports.currentYearMonth = currentYearMonth;
exports.PLATFORM_CONFIG = {
    DISCORD: {
        platform: 'DISCORD',
        name: 'Discord',
        charLimit: 4096,
        rateLimitPerMinute: 30,
        markdownSupported: true,
        imageSupported: true,
        maxImages: 1,
        maxVideos: 10,
        mixedMedia: true,
    },
    DEVTO: {
        platform: 'DEVTO',
        name: 'Dev.to',
        charLimit: 70000,
        rateLimitPerMinute: 10,
        markdownSupported: true,
        imageSupported: true,
        maxImages: 1,
        maxVideos: 0,
        mixedMedia: false,
    },
    TELEGRAM: {
        platform: 'TELEGRAM',
        name: 'Telegram',
        charLimit: 4096,
        rateLimitPerMinute: 30,
        markdownSupported: false,
        imageSupported: true,
        maxImages: 1,
        maxVideos: 1,
        mixedMedia: false,
    },
    BLUESKY: {
        platform: 'BLUESKY',
        name: 'Bluesky',
        charLimit: 300,
        rateLimitPerMinute: null,
        markdownSupported: false,
        imageSupported: true,
        maxImages: 4,
        maxVideos: 1,
        mixedMedia: false,
    },
    TWITTER: {
        platform: 'TWITTER',
        name: 'X (Twitter)',
        charLimit: 280,
        rateLimitPerMinute: 50,
        markdownSupported: false,
        imageSupported: true,
        maxImages: 4,
        maxVideos: 1,
        mixedMedia: false,
    },
    LINKEDIN: {
        platform: 'LINKEDIN',
        name: 'LinkedIn',
        charLimit: 3000,
        rateLimitPerMinute: null,
        markdownSupported: false,
        imageSupported: false,
        maxImages: 0,
        maxVideos: 0,
        mixedMedia: false,
    },
    MASTODON: {
        platform: 'MASTODON',
        name: 'Mastodon',
        charLimit: 500,
        rateLimitPerMinute: 30,
        markdownSupported: true,
        imageSupported: true,
        maxImages: 4,
        maxVideos: 1,
        mixedMedia: false,
    },
    WORDPRESS: {
        platform: 'WORDPRESS',
        name: 'WordPress',
        charLimit: 200,
        rateLimitPerMinute: null,
        markdownSupported: true,
        imageSupported: true,
        maxImages: 1,
        maxVideos: 0,
        mixedMedia: false,
    },
    TWITTER_COOKIE: {
        platform: 'TWITTER_COOKIE',
        name: 'X (Twitter)',
        charLimit: 280,
        rateLimitPerMinute: 30,
        markdownSupported: false,
        imageSupported: false,
        maxImages: 0,
        maxVideos: 0,
        mixedMedia: false,
    },
    FACEBOOK: {
        platform: 'FACEBOOK',
        name: 'Facebook',
        charLimit: 63206,
        rateLimitPerMinute: 200,
        markdownSupported: false,
        imageSupported: true,
        maxImages: 1,
        maxVideos: 1,
        mixedMedia: false,
    },
    INSTAGRAM: {
        platform: 'INSTAGRAM',
        name: 'Instagram',
        charLimit: 2200,
        rateLimitPerMinute: 25,
        markdownSupported: false,
        imageSupported: true,
        maxImages: 1,
        maxVideos: 1,
        mixedMedia: false,
    },
    YOUTUBE: {
        platform: 'YOUTUBE',
        name: 'YouTube',
        charLimit: 100,
        rateLimitPerMinute: null,
        markdownSupported: false,
        imageSupported: false,
        maxImages: 0,
        maxVideos: 1,
        mixedMedia: false,
    },
    THREADS: {
        platform: 'THREADS',
        name: 'Threads',
        charLimit: 500,
        rateLimitPerMinute: null,
        markdownSupported: false,
        imageSupported: true,
        maxImages: 1,
        maxVideos: 1,
        mixedMedia: false,
    },
    HASHNODE: {
        platform: 'HASHNODE',
        name: 'Hashnode (retained for data compat)',
        charLimit: 100000,
        rateLimitPerMinute: null,
        markdownSupported: true,
        imageSupported: true,
        maxImages: 1,
        maxVideos: 0,
        mixedMedia: false,
    },
};
exports.RETRY_BACKOFF_MS = [10000, 60000, 300000];
exports.MAX_RETRY_ATTEMPTS = 3;
exports.X_MONTHLY_POST_BUDGET_DEFAULT = 450;
function getXMonthlyPostBudget() {
    const env = process.env.X_MONTHLY_POST_BUDGET;
    if (env === undefined || env.trim() === '') {
        return exports.X_MONTHLY_POST_BUDGET_DEFAULT;
    }
    const n = Number.parseInt(env, 10);
    if (Number.isNaN(n) || n < 0) {
        return exports.X_MONTHLY_POST_BUDGET_DEFAULT;
    }
    return n;
}
function currentYearMonth(now = new Date()) {
    const year = now.getUTCFullYear();
    const month = String(now.getUTCMonth() + 1).padStart(2, '0');
    return `${year}-${month}`;
}
//# sourceMappingURL=config.js.map