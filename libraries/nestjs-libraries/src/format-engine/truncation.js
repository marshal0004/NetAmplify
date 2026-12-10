"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.truncateWithEllipsis = truncateWithEllipsis;
exports.truncatePreservingUrl = truncatePreservingUrl;
exports.stripMarkdown = stripMarkdown;
exports.toHashtags = toHashtags;
const ELLIPSIS = '…';
function truncateWithEllipsis(text, maxChars, ellipsis = ELLIPSIS) {
    if (maxChars <= 0)
        return '';
    const graphemes = Array.from(text);
    if (graphemes.length <= maxChars)
        return text;
    if (maxChars <= ellipsis.length)
        return ellipsis.slice(0, maxChars);
    return graphemes.slice(0, maxChars - ellipsis.length).join('') + ellipsis;
}
function truncatePreservingUrl(body, url, maxChars) {
    if (!url) {
        const truncated = truncateWithEllipsis(body, maxChars);
        return { body: truncated, truncated: truncated !== body };
    }
    const urlLine = `\n${url}`;
    const reserved = urlLine.length;
    if (maxChars <= reserved) {
        return { body: '', truncated: true };
    }
    const bodyMax = maxChars - reserved;
    const truncatedBody = truncateWithEllipsis(body, bodyMax);
    return {
        body: truncatedBody + urlLine,
        truncated: truncatedBody !== body,
    };
}
function stripMarkdown(s) {
    return s
        .replace(/^#{1,6}\s+/gm, '')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/__([^_]+)__/g, '$1')
        .replace(/\*([^*]+)\*/g, '$1')
        .replace(/_([^_]+)_/g, '$1')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/```[\s\S]*?```/g, (m) => m.split('\n').slice(1, -1).join('\n').trim())
        .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
        .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '$1 ($2)')
        .replace(/^>\s+/gm, '')
        .replace(/^[\s]*[-*+]\s+/gm, '')
        .replace(/^[\s]*\d+\.\s+/gm, '')
        .replace(/^---+\s*$/gm, '')
        .trim();
}
function toHashtags(techStack) {
    return techStack
        .map((t) => t.toLowerCase().replace(/[^a-z0-9]/g, ''))
        .filter((t) => t.length > 0);
}
//# sourceMappingURL=truncation.js.map