"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.wordpressFormatter = void 0;
const truncation_1 = require("./truncation");
const config_1 = require("../platforms/config");
const WORDPRESS_TITLE_LIMIT = config_1.PLATFORM_CONFIG.WORDPRESS.charLimit;
const WORDPRESS_BODY_LIMIT = 100000;
const wordpressFormatter = (postCard, profile, options) => {
    const hashtags = (0, truncation_1.toHashtags)(postCard.techStack);
    const title = postCard.title.length > WORDPRESS_TITLE_LIMIT
        ? postCard.title.slice(0, WORDPRESS_TITLE_LIMIT - 1) + '…'
        : postCard.title;
    const lines = [];
    if (postCard.summary) {
        lines.push(`> **${postCard.summary}**`);
        lines.push('');
    }
    if (postCard.description) {
        lines.push(postCard.description);
        lines.push('');
    }
    const linkLines = [];
    if (postCard.repoUrl) {
        linkLines.push(`- 📦 **Source code**: ${postCard.repoUrl}`);
    }
    if (postCard.liveUrl) {
        linkLines.push(`- 🌐 **Live demo**: ${postCard.liveUrl}`);
    }
    if (linkLines.length > 0) {
        lines.push('## Links');
        lines.push('');
        lines.push(...linkLines);
        lines.push('');
    }
    if (postCard.techStack.length > 0) {
        lines.push('## Tech Stack');
        lines.push('');
        lines.push(postCard.techStack.map((t) => `- \`${t}\``).join('\n'));
        lines.push('');
    }
    if (hashtags.length > 0) {
        lines.push(hashtags.map((t) => `#${t}`).join(' '));
        lines.push('');
    }
    if (profile === null || profile === void 0 ? void 0 : profile.name) {
        lines.push('---');
        lines.push(`*Posted by ${profile.name} via NetAmplify*`);
    }
    const body = lines.join('\n').slice(0, WORDPRESS_BODY_LIMIT);
    return {
        title,
        body,
        url: postCard.repoUrl || postCard.liveUrl,
        hashtags,
        options: Object.assign({}, options),
        charCount: body.length,
        limit: WORDPRESS_BODY_LIMIT,
    };
};
exports.wordpressFormatter = wordpressFormatter;
//# sourceMappingURL=wordpress.js.map