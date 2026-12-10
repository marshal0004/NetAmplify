"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.telegramFormatter = void 0;
const truncation_1 = require("./truncation");
const TELEGRAM_LIMIT = 4096;
function escapeHtml(s) {
    return s
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}
const telegramFormatter = (postCard, _profile, options) => {
    const url = postCard.repoUrl || postCard.liveUrl;
    const hashtags = (0, truncation_1.toHashtags)(postCard.techStack);
    const hashtagsLine = hashtags.length > 0
        ? `\n\n${hashtags.map((t) => `#${t}`).join(' ')}`
        : '';
    const urlLine = url ? `\n<a href="${escapeHtml(url)}">${escapeHtml(url)}</a>` : '';
    const titleHtml = `<b>${escapeHtml(postCard.title)}</b>`;
    const summaryHtml = postCard.summary ? `\n\n${escapeHtml((0, truncation_1.stripMarkdown)(postCard.summary))}` : '';
    const bodyHtml = postCard.description ? `\n\n${escapeHtml((0, truncation_1.stripMarkdown)(postCard.description))}` : '';
    let body = `${titleHtml}${summaryHtml}${bodyHtml}${urlLine}${hashtagsLine}`;
    if (body.length > TELEGRAM_LIMIT) {
        body = (0, truncation_1.truncateWithEllipsis)(body, TELEGRAM_LIMIT);
    }
    return {
        title: postCard.title,
        body,
        url,
        hashtags,
        options: Object.assign({}, options),
        charCount: body.length,
        limit: TELEGRAM_LIMIT,
    };
};
exports.telegramFormatter = telegramFormatter;
//# sourceMappingURL=telegram.js.map