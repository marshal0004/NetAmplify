"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TelegramAdapter = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const adapter_interface_1 = require("../adapter.interface");
const TELEGRAM_API_BASE = 'https://api.telegram.org';
let TelegramAdapter = class TelegramAdapter {
    constructor() {
        this.platform = 'TELEGRAM';
        this.name = 'Telegram';
        this.toolTip = 'Paste your bot token + channel @username';
        this.kind = 'SIMPLE';
    }
    configured() {
        return true;
    }
    async validateCredentials(input) {
        const botToken = input.botToken;
        const channel = input.channel;
        if (!botToken || typeof botToken !== 'string') {
            throw new adapter_interface_1.PublishError('VALIDATION', 'botToken is required');
        }
        if (!channel || typeof channel !== 'string') {
            throw new adapter_interface_1.PublishError('VALIDATION', 'channel is required');
        }
        const channelClean = channel.startsWith('@') ? channel : `@${channel}`;
        const meResp = (await (await fetch(`${TELEGRAM_API_BASE}/bot${botToken}/getMe`)).json());
        if (!meResp.ok || !meResp.result) {
            const reason = meResp.description || 'unknown error';
            if (reason.toLowerCase().includes('unauthorized')) {
                throw new adapter_interface_1.PublishError('AUTH', `Bot token invalid: ${reason}`);
            }
            throw new adapter_interface_1.PublishError('AUTH', `Telegram getMe failed: ${reason}`);
        }
        const botUsername = meResp.result.username;
        const chatResp = (await (await fetch(`${TELEGRAM_API_BASE}/bot${botToken}/getChat?chat_id=${encodeURIComponent(channelClean)}`)).json());
        if (!chatResp.ok || !chatResp.result) {
            const reason = chatResp.description || 'unknown error';
            if (reason.toLowerCase().includes('chat not found')) {
                throw new adapter_interface_1.PublishError('AUTH', `Channel ${channelClean} not found — make your bot an admin of the channel first`);
            }
            if (reason.toLowerCase().includes('forbidden')) {
                throw new adapter_interface_1.PublishError('AUTH', `Bot is not an admin of ${channelClean} — add the bot to the channel as admin`);
            }
            throw new adapter_interface_1.PublishError('AUTH', `Telegram getChat failed: ${reason}`);
        }
        const chat = chatResp.result;
        return {
            identity: {
                id: String(chat.id),
                username: chat.title || chat.username || channelClean,
            },
            credentials: {
                botToken,
                channel: channelClean,
                botUsername,
            },
        };
    }
    async publish(credentials, formatted) {
        var _a, _b, _c, _d, _e, _f, _g, _h;
        const creds = credentials;
        if (!creds.botToken || !creds.channel) {
            throw new adapter_interface_1.PublishError('AUTH', 'Telegram bot token or channel missing from credentials');
        }
        const linkHtml = formatted.url
            ? ` <a href="${formatted.url}">${formatted.url}</a>`
            : '';
        const tagsHtml = formatted.hashtags && formatted.hashtags.length > 0
            ? `\n\n${formatted.hashtags.map((t) => `#${t}`).join(' ')}`
            : '';
        const text = `<b>${escapeHtml(formatted.title)}</b>\n\n${formatted.body}${linkHtml}${tagsHtml}`;
        if (text.length > 4096) {
            throw new adapter_interface_1.PublishError('VALIDATION', `Telegram message exceeds 4096 chars (got ${text.length})`);
        }
        const disableNotif = ((_a = formatted.options) === null || _a === void 0 ? void 0 : _a.disableNotification) === true;
        const body = new URLSearchParams(Object.assign({ chat_id: creds.channel, text, parse_mode: 'HTML', disable_web_page_preview: 'false' }, (disableNotif ? { disable_notification: 'true' } : {})));
        const resp = await fetch(`${TELEGRAM_API_BASE}/bot${creds.botToken}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: body.toString(),
        });
        if (resp.status === 401) {
            const data = (await resp.json());
            throw new adapter_interface_1.PublishError('AUTH', `Telegram bot token invalid: ${data.description || 'unauthorized'}`);
        }
        if (resp.status === 429) {
            const data = (await resp.json());
            throw new adapter_interface_1.PublishError('RATE', `Telegram rate-limited${((_b = data.parameters) === null || _b === void 0 ? void 0 : _b.retry_after) ? ` (retry after ${data.parameters.retry_after}s)` : ''}`);
        }
        if (!resp.ok) {
            const data = (await resp.json());
            const reason = data.description || `HTTP ${resp.status}`;
            if (reason.toLowerCase().includes('chat not found') || reason.toLowerCase().includes('forbidden')) {
                throw new adapter_interface_1.PublishError('AUTH', `Bot no longer admin of channel: ${reason}`);
            }
            throw new adapter_interface_1.PublishError('NETWORK', `Telegram publish failed: ${reason}`);
        }
        const data = (await resp.json());
        const msgId = (_c = data.result) === null || _c === void 0 ? void 0 : _c.message_id;
        if (!msgId) {
            throw new adapter_interface_1.PublishError('NETWORK', 'Telegram returned no message_id');
        }
        const chatUsername = (_e = (_d = data.result) === null || _d === void 0 ? void 0 : _d.chat) === null || _e === void 0 ? void 0 : _e.username;
        return {
            id: String(msgId),
            url: chatUsername
                ? `https://t.me/${chatUsername}/${msgId}`
                : `https://t.me/c/${Math.abs((_h = (_g = (_f = data.result) === null || _f === void 0 ? void 0 : _f.chat) === null || _g === void 0 ? void 0 : _g.id) !== null && _h !== void 0 ? _h : 0)}/${msgId}`,
        };
    }
};
exports.TelegramAdapter = TelegramAdapter;
exports.TelegramAdapter = TelegramAdapter = tslib_1.__decorate([
    (0, common_1.Injectable)()
], TelegramAdapter);
function escapeHtml(s) {
    return s
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}
//# sourceMappingURL=telegram.adapter.js.map