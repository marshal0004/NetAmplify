"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.blueskyFormatter = void 0;
const truncation_1 = require("./truncation");
const config_1 = require("../platforms/config");
const BLUESKY_LIMIT = config_1.PLATFORM_CONFIG.BLUESKY.charLimit;
const blueskyFormatter = (postCard, _profile, options) => {
    const url = postCard.repoUrl || postCard.liveUrl;
    const hashtags = (0, truncation_1.toHashtags)(postCard.techStack);
    const hashtagsLine = hashtags.length > 0
        ? `\n\n${hashtags.map((t) => `#${t}`).join(' ')}`
        : '';
    const urlLine = url ? `\n${url}` : '';
    const titlePart = postCard.title;
    const summaryPart = postCard.summary ? `\n\n${(0, truncation_1.stripMarkdown)(postCard.summary)}` : '';
    const descriptionPart = postCard.description ? `\n\n${(0, truncation_1.stripMarkdown)(postCard.description)}` : '';
    const fullText = `${titlePart}${summaryPart}${descriptionPart}${urlLine}${hashtagsLine}`;
    const text = (0, truncation_1.truncateWithEllipsis)(fullText, BLUESKY_LIMIT);
    return {
        title: postCard.title,
        body: text,
        url,
        hashtags,
        options: Object.assign(Object.assign({}, (postCard.imageUrl ? { imageUrl: postCard.imageUrl } : {})), options),
        charCount: Array.from(text).length,
        limit: BLUESKY_LIMIT,
    };
};
exports.blueskyFormatter = blueskyFormatter;
//# sourceMappingURL=bluesky.js.map