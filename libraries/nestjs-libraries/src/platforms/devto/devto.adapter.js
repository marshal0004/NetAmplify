"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DevtoAdapter = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const adapter_interface_1 = require("../adapter.interface");
const uploads_dir_1 = require("../../services/uploads-dir");
const DEVTO_API_BASE = 'https://dev.to/api';
function parseRetryAfterSeconds(resp) {
    const raw = resp.headers.get('retry-after');
    if (!raw)
        return undefined;
    const seconds = Number(raw.trim());
    return Number.isFinite(seconds) && seconds > 0 ? seconds : undefined;
}
let DevtoAdapter = class DevtoAdapter {
    constructor() {
        this.platform = 'DEVTO';
        this.name = 'Dev.to';
        this.toolTip = 'Paste your Dev.to API key';
        this.kind = 'SIMPLE';
    }
    configured() {
        return true;
    }
    async validateCredentials(input) {
        const apiKey = input.apiKey;
        if (!apiKey || typeof apiKey !== 'string') {
            throw new adapter_interface_1.PublishError('VALIDATION', 'apiKey is required');
        }
        const resp = await fetch(`${DEVTO_API_BASE}/users/me`, {
            method: 'GET',
            headers: { 'api-key': apiKey },
        });
        if (resp.status === 401) {
            throw new adapter_interface_1.PublishError('AUTH', 'Dev.to API key is invalid — regenerate from dev.to/settings/extensions');
        }
        if (resp.status === 429) {
            throw new adapter_interface_1.PublishError('RATE', 'Dev.to is rate-limiting — try again in a moment', undefined, parseRetryAfterSeconds(resp));
        }
        if (!resp.ok) {
            const text = await resp.text();
            throw new adapter_interface_1.PublishError('NETWORK', `Dev.to validation failed (${resp.status}): ${text}`);
        }
        const data = (await resp.json());
        return {
            identity: {
                id: String(data.id),
                username: data.username,
            },
            credentials: { apiKey },
        };
    }
    async publish(credentials, formatted) {
        var _a, _b, _c;
        const creds = credentials;
        if (!creds.apiKey) {
            throw new adapter_interface_1.PublishError('AUTH', 'Dev.to API key missing from credentials');
        }
        const opt = (_a = formatted.options) !== null && _a !== void 0 ? _a : {};
        const tagSource = Array.isArray(opt.tags)
            ? opt.tags.map(String)
            : ((_b = formatted.hashtags) !== null && _b !== void 0 ? _b : []);
        const tags = tagSource
            .map((t) => t.toLowerCase().replace(/[^a-z0-9]/g, ''))
            .filter((t) => t.length > 0)
            .slice(0, 4);
        const published = typeof opt.published === 'boolean' ? opt.published : true;
        let canonicalUrl;
        const rawCanonical = typeof opt.canonicalUrl === 'string' ? opt.canonicalUrl.trim() : '';
        if (rawCanonical) {
            try {
                const parsed = new URL(rawCanonical);
                if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
                    canonicalUrl = rawCanonical;
                }
            }
            catch (_d) {
            }
        }
        let mainImage;
        let videoEmbed;
        if ((_c = formatted.options) === null || _c === void 0 ? void 0 : _c.imageUrl) {
            const rawUrl = formatted.options.imageUrl;
            if ((0, uploads_dir_1.isVideoMedia)(rawUrl)) {
                const publicVideoUrl = await (0, uploads_dir_1.ensurePublicMediaUrl)(rawUrl);
                videoEmbed = `\n\n<video controls preload="metadata" src="${publicVideoUrl}"></video>\n`;
            }
            else {
                const resolved = (0, uploads_dir_1.resolvePublicMediaUrl)(rawUrl);
                if (resolved) {
                    if (!resolved.includes('localhost') &&
                        !resolved.includes('127.0.0.1') &&
                        resolved.startsWith('https://')) {
                        mainImage = resolved;
                    }
                }
            }
        }
        let body = formatted.body;
        if (/^cover_image:.*$/m.test(body)) {
            if (mainImage) {
                body = body.replace(/^(cover_image:).*$/m, `$1 ${mainImage}`);
            }
            else {
                body = body.replace(/^cover_image:.*\n?/m, '');
            }
        }
        if (videoEmbed) {
            body = body + videoEmbed;
        }
        const payload = {
            article: Object.assign(Object.assign({ title: formatted.title, body_markdown: body, tags,
                published }, (mainImage ? { main_image: mainImage } : {})), (canonicalUrl ? { canonical_url: canonicalUrl } : {})),
        };
        const resp = await fetch(`${DEVTO_API_BASE}/articles`, {
            method: 'POST',
            headers: {
                'api-key': creds.apiKey,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(payload),
        });
        if (resp.status === 401) {
            throw new adapter_interface_1.PublishError('AUTH', 'Dev.to API key is invalid or revoked — user must reconnect');
        }
        if (resp.status === 429) {
            throw new adapter_interface_1.PublishError('RATE', 'Dev.to is rate-limiting — try again later', undefined, parseRetryAfterSeconds(resp));
        }
        if (resp.status === 422) {
            const text = await resp.text();
            if (mainImage && /Main image is not a valid URL/i.test(text)) {
                const _e = payload.article, { main_image: _drop } = _e, articleWithoutImage = tslib_1.__rest(_e, ["main_image"]);
                const retryResp = await fetch(`${DEVTO_API_BASE}/articles`, {
                    method: 'POST',
                    headers: {
                        'api-key': creds.apiKey,
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify({ article: articleWithoutImage }),
                });
                if (retryResp.ok) {
                    const retryData = (await retryResp.json());
                    return {
                        id: String(retryData.id),
                        url: retryData.url ||
                            `https://dev.to${retryData.path || `/${retryData.slug}`}`,
                    };
                }
                const retryText = await retryResp.text();
                throw new adapter_interface_1.PublishError('VALIDATION', `Dev.to rejected article (text-only retry after image fetch failed): ${retryText}`);
            }
            throw new adapter_interface_1.PublishError('VALIDATION', `Dev.to rejected article: ${text}`);
        }
        if (!resp.ok) {
            const text = await resp.text();
            throw new adapter_interface_1.PublishError('NETWORK', `Dev.to publish failed (${resp.status}): ${text}`);
        }
        const data = (await resp.json());
        if (!data.url && !data.path) {
            throw new adapter_interface_1.PublishError('NETWORK', 'Dev.to returned no article URL');
        }
        return {
            id: String(data.id),
            url: data.url || `https://dev.to${data.path || `/${data.slug}`}`,
        };
    }
};
exports.DevtoAdapter = DevtoAdapter;
exports.DevtoAdapter = DevtoAdapter = tslib_1.__decorate([
    (0, common_1.Injectable)()
], DevtoAdapter);
//# sourceMappingURL=devto.adapter.js.map