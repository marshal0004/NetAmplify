"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.xFormatter = void 0;
const truncation_1 = require("./truncation");
const config_1 = require("../platforms/config");
const X_LIMIT = config_1.PLATFORM_CONFIG.TWITTER.charLimit;
const X_URL_LENGTH = 23;
const X_HASHTAG_PREFIX = '#';
const xFormatter = (postCard, _profile, options) => {
    const hashtags = (0, truncation_1.toHashtags)(postCard.techStack);
    const hashtagsLine = hashtags.length > 0
        ? hashtags.map((t) => `${X_HASHTAG_PREFIX}${t}`).join(' ')
        : '';
    const url = postCard.repoUrl || postCard.liveUrl;
    const urlReserve = url ? X_URL_LENGTH + 1 : 0;
    const hashtagsReserve = hashtagsLine.length > 0 ? hashtagsLine.length + 1 : 0;
    const reserved = urlReserve + hashtagsReserve;
    if (reserved >= X_LIMIT) {
        return {
            title: '',
            body: (0, truncation_1.truncateWithEllipsis)('', X_LIMIT),
            url,
            hashtags: [],
            options: Object.assign(Object.assign({}, (postCard.imageUrl ? { imageUrl: postCard.imageUrl } : {})), options),
            charCount: X_LIMIT,
            limit: X_LIMIT,
        };
    }
    const available = X_LIMIT - reserved;
    const titleBody = `${postCard.title}\n${postCard.summary}\n${postCard.description}`.trim();
    const truncatedBody = (0, truncation_1.truncateWithEllipsis)(titleBody, available);
    return {
        title: '',
        body: truncatedBody,
        url,
        hashtags,
        options: Object.assign(Object.assign({}, (postCard.imageUrl ? { imageUrl: postCard.imageUrl } : {})), options),
        charCount: truncatedBody.length + reserved,
        limit: X_LIMIT,
    };
};
exports.xFormatter = xFormatter;
//# sourceMappingURL=x.js.map