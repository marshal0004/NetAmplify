"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.discordFormatter = void 0;
const truncation_1 = require("./truncation");
const DISCORD_TITLE_LIMIT = 256;
const DISCORD_DESC_LIMIT = 4096;
const discordFormatter = (postCard, _profile, options) => {
    const title = (0, truncation_1.truncateWithEllipsis)(postCard.title, DISCORD_TITLE_LIMIT);
    const descParts = [];
    if (postCard.summary)
        descParts.push(`*${postCard.summary}*`);
    descParts.push(postCard.description);
    const descFull = descParts.join('\n\n');
    const body = (0, truncation_1.truncateWithEllipsis)(descFull, DISCORD_DESC_LIMIT);
    const hashtags = (0, truncation_1.toHashtags)(postCard.techStack);
    const fields = [];
    if (hashtags.length > 0) {
        fields.push({
            name: 'Tech Stack',
            value: hashtags.map((t) => `\`${t}\``).join(' '),
        });
    }
    const links = [];
    if (postCard.repoUrl)
        links.push(`[Repo](${postCard.repoUrl})`);
    if (postCard.liveUrl)
        links.push(`[Live](${postCard.liveUrl})`);
    if (links.length > 0) {
        fields.push({
            name: 'Links',
            value: links.join(' • '),
        });
    }
    return {
        title,
        body,
        url: postCard.repoUrl || postCard.liveUrl,
        hashtags,
        options: Object.assign({ fields }, options),
        charCount: body.length,
        limit: DISCORD_DESC_LIMIT,
    };
};
exports.discordFormatter = discordFormatter;
//# sourceMappingURL=discord.js.map