"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.linkedinFormatter = void 0;
const truncation_1 = require("./truncation");
const config_1 = require("../platforms/config");
const LINKEDIN_LIMIT = config_1.PLATFORM_CONFIG.LINKEDIN.charLimit;
const linkedinFormatter = (postCard, profile, options) => {
    const hashtags = (0, truncation_1.toHashtags)(postCard.techStack).slice(0, 3);
    const hashtagsLine = hashtags.length > 0 ? hashtags.map((t) => `#${t}`).join(' ') : '';
    const url = postCard.repoUrl || postCard.liveUrl;
    const titlePart = postCard.title;
    const summaryPart = postCard.summary ? `\n\n${postCard.summary}` : '';
    const descriptionPart = postCard.description ? `\n\n${(0, truncation_1.stripMarkdown)(postCard.description)}` : '';
    const profilePart = (profile === null || profile === void 0 ? void 0 : profile.name) ? `\n\n— ${profile.name}` : '';
    const hashtagsPart = hashtagsLine ? `\n\n${hashtagsLine}` : '';
    const urlPart = url ? `\n${url}` : '';
    const fullBody = `${titlePart}${summaryPart}${descriptionPart}${profilePart}${hashtagsPart}`;
    const { body: truncatedBody, truncated } = (0, truncation_1.truncatePreservingUrl)(fullBody + hashtagsPart, urlPart, LINKEDIN_LIMIT);
    return {
        title: '',
        body: truncatedBody,
        url,
        hashtags,
        options: Object.assign(Object.assign(Object.assign({}, (postCard.imageUrl ? { imageUrl: postCard.imageUrl } : {})), (postCard.mediaUrls && postCard.mediaUrls.length > 0
            ? { mediaUrls: postCard.mediaUrls }
            : {})), options),
        charCount: truncatedBody.length,
        limit: LINKEDIN_LIMIT,
    };
};
exports.linkedinFormatter = linkedinFormatter;
//# sourceMappingURL=linkedin.js.map