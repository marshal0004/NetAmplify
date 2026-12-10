"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DiscordAdapter = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const adapter_interface_1 = require("../adapter.interface");
const DISCORD_RATE_LIMIT_PER_MINUTE = 30;
let DiscordAdapter = class DiscordAdapter {
    constructor() {
        this.platform = 'DISCORD';
        this.name = 'Discord';
        this.toolTip = 'Paste a webhook URL from your server';
        this.kind = 'SIMPLE';
    }
    configured() {
        return true;
    }
    async validateCredentials(input) {
        const webhookUrl = input.webhookUrl;
        if (!webhookUrl || typeof webhookUrl !== 'string') {
            throw new adapter_interface_1.PublishError('VALIDATION', 'webhookUrl is required');
        }
        if (!webhookUrl.startsWith('https://')) {
            throw new adapter_interface_1.PublishError('VALIDATION', 'Discord webhook URL must start with https://');
        }
        const resp = await fetch(webhookUrl, { method: 'GET' });
        if (resp.status === 401 || resp.status === 403 || resp.status === 404) {
            throw new adapter_interface_1.PublishError('AUTH', `Discord webhook URL is invalid or revoked (${resp.status})`);
        }
        if (resp.status === 429) {
            throw new adapter_interface_1.PublishError('RATE', 'Discord webhook is rate-limited — try again in a moment');
        }
        if (!resp.ok) {
            const text = await resp.text();
            throw new adapter_interface_1.PublishError('NETWORK', `Discord webhook validation failed (${resp.status}): ${text}`);
        }
        const data = (await resp.json());
        return {
            identity: {
                id: data.channel_id,
                username: `#${data.name}`,
            },
            credentials: {
                webhookUrl,
                webhookId: data.id,
            },
        };
    }
    async publish(credentials, formatted) {
        var _a, _b;
        const creds = credentials;
        if (!creds.webhookUrl) {
            throw new adapter_interface_1.PublishError('AUTH', 'Discord webhook URL missing from credentials');
        }
        const embed = {
            title: formatted.title.slice(0, 256),
            description: formatted.body.slice(0, 4096),
        };
        if (formatted.url) {
            embed.url = formatted.url;
        }
        const fields = [];
        if (formatted.hashtags && formatted.hashtags.length > 0) {
            fields.push({
                name: 'Tech Stack',
                value: formatted.hashtags.map((t) => `\`${t}\``).join(' '),
            });
        }
        if (fields.length > 0) {
            embed.fields = fields.slice(0, 25);
        }
        const optUsername = (_b = (_a = formatted.options) === null || _a === void 0 ? void 0 : _a.username) === null || _b === void 0 ? void 0 : _b.trim();
        const body = {
            embeds: [embed],
            username: optUsername || 'NetAmplify',
        };
        const resp = await fetch(`${creds.webhookUrl}?wait=true`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
        if (resp.status === 401 || resp.status === 403 || resp.status === 404) {
            throw new adapter_interface_1.PublishError('AUTH', 'Discord webhook is invalid or revoked — user must reconnect');
        }
        if (resp.status === 429) {
            const retryAfter = resp.headers.get('Retry-After');
            throw new adapter_interface_1.PublishError('RATE', `Discord rate-limited${retryAfter ? ` (retry after ${retryAfter}s)` : ''}`);
        }
        if (!resp.ok) {
            const text = await resp.text();
            throw new adapter_interface_1.PublishError('NETWORK', `Discord publish failed (${resp.status}): ${text}`);
        }
        const data = (await resp.json());
        return {
            id: data.id,
            url: `https://discord.com/channels/${data.channel_id}/${data.id}`,
        };
    }
};
exports.DiscordAdapter = DiscordAdapter;
exports.DiscordAdapter = DiscordAdapter = tslib_1.__decorate([
    (0, common_1.Injectable)()
], DiscordAdapter);
//# sourceMappingURL=discord.adapter.js.map