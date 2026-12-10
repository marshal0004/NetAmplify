"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.devtoFormatter = void 0;
const truncation_1 = require("./truncation");
const DEVTO_TITLE_LIMIT = 128;
const DEVTO_TAG_LIMIT = 4;
const DEVTO_BODY_LIMIT = 70000;
const devtoFormatter = (postCard, _profile, options) => {
    const title = (0, truncation_1.truncateWithEllipsis)(postCard.title, DEVTO_TITLE_LIMIT);
    const frontmatter = ['---'];
    if (postCard.imageUrl) {
        frontmatter.push(`cover_image: ${postCard.imageUrl}`);
    }
    frontmatter.push('published: true');
    frontmatter.push('---');
    const frontmatterText = frontmatter.join('\n');
    const bodyParts = [frontmatterText];
    if (postCard.summary) {
        bodyParts.push(`\n> ${postCard.summary}\n`);
    }
    bodyParts.push(postCard.description);
    if (postCard.techStack.length > 0) {
        bodyParts.push(`\n**Tech Stack:** ${postCard.techStack.join(', ')}`);
    }
    const links = [];
    if (postCard.repoUrl)
        links.push(`- [Repo](${postCard.repoUrl})`);
    if (postCard.liveUrl)
        links.push(`- [Live](${postCard.liveUrl})`);
    if (links.length > 0) {
        bodyParts.push('\n' + links.join('\n'));
    }
    let body = bodyParts.join('\n');
    if (body.length > DEVTO_BODY_LIMIT) {
        body = (0, truncation_1.truncateWithEllipsis)(body, DEVTO_BODY_LIMIT);
    }
    const devtoDefaults = {};
    if (postCard.imageUrl)
        devtoDefaults.imageUrl = postCard.imageUrl;
    const canonical = postCard.repoUrl || postCard.liveUrl;
    if (canonical)
        devtoDefaults.canonicalUrl = canonical;
    return {
        title,
        body,
        url: postCard.repoUrl || postCard.liveUrl,
        hashtags: (0, truncation_1.toHashtags)(postCard.techStack).slice(0, DEVTO_TAG_LIMIT),
        options: Object.assign(Object.assign({}, devtoDefaults), options),
        charCount: body.length,
        limit: DEVTO_BODY_LIMIT,
    };
};
exports.devtoFormatter = devtoFormatter;
//# sourceMappingURL=devto.js.map