"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.mastodonFormatter = void 0;
const truncation_1 = require("./truncation");
const config_1 = require("../platforms/config");
const MASTODON_LIMIT = config_1.PLATFORM_CONFIG.MASTODON.charLimit;
const mastodonFormatter = (postCard, profile, options) => {
    const hashtags = (0, truncation_1.toHashtags)(postCard.techStack);
    const hashtagsLine = hashtags.length > 0
        ? `\n\n${hashtags.map((t) => `#${t}`).join(' ')}`
        : '';
    const url = postCard.repoUrl || postCard.liveUrl;
    const urlLine = url ? `\n\n${url}` : '';
    const reserved = urlLine.length + hashtagsLine.length;
    if (reserved >= MASTODON_LIMIT) {
        return {
            title: '',
            body: (0, truncation_1.truncateWithEllipsis)('', MASTODON_LIMIT),
            url,
            hashtags,
            options: Object.assign({}, options),
            charCount: MASTODON_LIMIT,
            limit: MASTODON_LIMIT,
        };
    }
    const available = MASTODON_LIMIT - reserved;
    const parts = [];
    if (postCard.title)
        parts.push(postCard.title);
    if (postCard.summary)
        parts.push(postCard.summary);
    if (postCard.description)
        parts.push(postCard.description);
    if (profile === null || profile === void 0 ? void 0 : profile.name) {
        parts.push(`\n— ${profile.name}`);
    }
    const fullBody = parts.join('\n\n');
    const truncatedBody = (0, truncation_1.truncateWithEllipsis)(fullBody, available);
    return {
        title: '',
        body: truncatedBody,
        url,
        hashtags,
        options: Object.assign({}, options),
        charCount: truncatedBody.length + reserved,
        limit: MASTODON_LIMIT,
    };
};
exports.mastodonFormatter = mastodonFormatter;
//# sourceMappingURL=mastodon.js.map