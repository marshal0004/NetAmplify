"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.FormatEngine = exports.FORMATTERS = void 0;
exports.formatForPlatform = formatForPlatform;
exports.formatForAllPlatforms = formatForAllPlatforms;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const x_1 = require("./x");
const linkedin_1 = require("./linkedin");
const discord_1 = require("./discord");
const devto_1 = require("./devto");
const telegram_1 = require("./telegram");
const bluesky_1 = require("./bluesky");
const mastodon_1 = require("./mastodon");
const wordpress_1 = require("./wordpress");
exports.FORMATTERS = {
    TWITTER: x_1.xFormatter,
    LINKEDIN: linkedin_1.linkedinFormatter,
    DISCORD: discord_1.discordFormatter,
    DEVTO: devto_1.devtoFormatter,
    TELEGRAM: telegram_1.telegramFormatter,
    BLUESKY: bluesky_1.blueskyFormatter,
    MASTODON: mastodon_1.mastodonFormatter,
    WORDPRESS: wordpress_1.wordpressFormatter,
    TWITTER_COOKIE: x_1.xFormatter,
    FACEBOOK: linkedin_1.linkedinFormatter,
    INSTAGRAM: linkedin_1.linkedinFormatter,
    YOUTUBE: linkedin_1.linkedinFormatter,
    THREADS: linkedin_1.linkedinFormatter,
};
function formatForPlatform(platform, postCard, profile = null, options = {}) {
    const formatter = exports.FORMATTERS[platform];
    if (!formatter) {
        throw new Error(`No formatter registered for platform: ${platform}`);
    }
    return formatter(postCard, profile, options);
}
function formatForAllPlatforms(postCard, profile, optionsByPlatform = {}) {
    const results = {};
    for (const platform of Object.keys(exports.FORMATTERS)) {
        const opts = optionsByPlatform[platform] || {};
        const formatted = formatForPlatform(platform, postCard, profile, opts);
        results[platform] = {
            platform,
            formatted,
            truncated: formatted.charCount >= formatted.limit,
        };
    }
    return results;
}
let FormatEngine = class FormatEngine {
    format(platform, postCard, profile = null, options = {}) {
        return formatForPlatform(platform, postCard, profile, options);
    }
    formatAll(postCard, profile, optionsByPlatform = {}) {
        return formatForAllPlatforms(postCard, profile, optionsByPlatform);
    }
};
exports.FormatEngine = FormatEngine;
exports.FormatEngine = FormatEngine = tslib_1.__decorate([
    (0, common_1.Injectable)()
], FormatEngine);
//# sourceMappingURL=index.js.map