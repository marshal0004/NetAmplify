"use strict";
var AiService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.AiService = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const uploads_dir_1 = require("../services/uploads-dir");
const error_mapper_1 = require("../services/error.mapper");
const GEMINI_MODEL_DEFAULT = 'gemini-3.8-flash';
const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const ZAI_BASE_DEFAULT = 'https://api.z.ai/api/paas/v4';
const ZAI_VLM_MODEL_DEFAULT = 'glm-4.6v-flash';
const ZAI_TEXT_MODEL_DEFAULT = 'glm-4.7-flash';
function resolveGeminiModel() {
    return (process.env.GEMINI_MODEL || GEMINI_MODEL_DEFAULT).trim();
}
function resolveGeminiTimeoutMs() {
    const raw = Number(process.env.GEMINI_TIMEOUT_MS);
    return Number.isFinite(raw) && raw > 0 ? raw : 30000;
}
function resolveGeminiMaxAttempts() {
    const raw = Number(process.env.GEMINI_MAX_ATTEMPTS);
    return Number.isFinite(raw) && raw >= 1 ? Math.floor(raw) : 3;
}
function resolveZaiBase() {
    return (process.env.ZAI_BASE_URL || ZAI_BASE_DEFAULT).trim().replace(/\/+$/, '');
}
function resolveZaiVlmModel() {
    return (process.env.ZAI_VLM_MODEL || ZAI_VLM_MODEL_DEFAULT).trim();
}
function resolveZaiTextModel() {
    return (process.env.ZAI_TEXT_MODEL || ZAI_TEXT_MODEL_DEFAULT).trim();
}
function resolveZaiTimeoutMs() {
    const raw = Number(process.env.ZAI_TIMEOUT_MS);
    return Number.isFinite(raw) && raw > 0 ? raw : 45000;
}
function resolveZaiMaxAttempts() {
    const keyCount = zaiKeys().length;
    const raw = Number(process.env.ZAI_MAX_ATTEMPTS);
    const byEnv = Number.isFinite(raw) && raw >= 1 ? Math.floor(raw) : Infinity;
    return Math.max(1, Math.min(byEnv, keyCount || 1));
}
function zaiKeys() {
    const keys = [process.env.ZAI_API_KEY, process.env.ZAI_API_KEY_2]
        .map((k) => (k || '').trim())
        .filter(Boolean);
    return [...new Set(keys)];
}
function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
}
let AiService = AiService_1 = class AiService {
    constructor() {
        this.logger = new common_1.Logger(AiService_1.name);
    }
    get geminiApiKey() {
        const key = process.env.GEMINI_API_KEY || '';
        if (!key) {
            throw new error_mapper_1.ServiceError('VALIDATION_ERROR', 'GEMINI_API_KEY is not set. Add it to your .env file (see the Gemini API key guide in the README) to enable AI content generation.');
        }
        return key;
    }
    get hasZaiKeys() {
        return zaiKeys().length > 0;
    }
    async callZai(req) {
        const keys = zaiKeys();
        if (!keys.length) {
            throw new error_mapper_1.ServiceError('VALIDATION_ERROR', 'ZAI_API_KEY is not set. Add it to your .env file (a second ZAI_API_KEY_2 enables automatic failover).');
        }
        const maxAttempts = resolveZaiMaxAttempts();
        let lastErr = null;
        for (let attempt = 0; attempt < maxAttempts; attempt++) {
            const key = keys[attempt % keys.length];
            try {
                return await this.callZaiOnce(req, key);
            }
            catch (e) {
                if (!(e instanceof error_mapper_1.ServiceError))
                    throw e;
                lastErr = e;
                this.logger.warn(`Z.ai call with key #${(attempt % keys.length) + 1} failed ` +
                    `(${e.message}); ${attempt + 1 < maxAttempts ? 'failing over to the next key' : 'no keys left'}`);
            }
        }
        throw (lastErr !== null && lastErr !== void 0 ? lastErr : new error_mapper_1.ServiceError('INTERNAL', 'Z.ai call failed with no keys configured'));
    }
    async callZaiOnce(req, key) {
        var _a, _b, _c, _d, _e, _f;
        const timeoutMs = resolveZaiTimeoutMs();
        let resp;
        try {
            resp = await fetch(`${resolveZaiBase()}/chat/completions`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${key}`,
                },
                body: JSON.stringify(req),
                signal: AbortSignal.timeout(timeoutMs),
            });
        }
        catch (e) {
            const isTimeout = e instanceof Error &&
                (e.name === 'TimeoutError' || e.name === 'AbortError');
            if (isTimeout) {
                throw new error_mapper_1.ServiceError('INTERNAL', `Z.ai API request timed out after ${timeoutMs}ms. Raise ZAI_TIMEOUT_MS or try again.`);
            }
            throw new error_mapper_1.ServiceError('INTERNAL', `Could not reach the Z.ai API: ${e instanceof Error ? e.message : String(e)}`);
        }
        let data = null;
        try {
            data = (await resp.json());
        }
        catch (_g) {
        }
        if (!resp.ok) {
            const msg = ((_a = data === null || data === void 0 ? void 0 : data.error) === null || _a === void 0 ? void 0 : _a.message) || `Z.ai API returned HTTP ${resp.status}`;
            throw new error_mapper_1.ServiceError(resp.status >= 400 && resp.status < 500 ? 'VALIDATION_ERROR' : 'INTERNAL', `Z.ai error (HTTP ${resp.status}${((_b = data === null || data === void 0 ? void 0 : data.error) === null || _b === void 0 ? void 0 : _b.code) ? `, code ${data.error.code}` : ''}): ${msg}`);
        }
        const text = ((_f = (_e = (_d = (_c = data === null || data === void 0 ? void 0 : data.choices) === null || _c === void 0 ? void 0 : _c[0]) === null || _d === void 0 ? void 0 : _d.message) === null || _e === void 0 ? void 0 : _e.content) === null || _f === void 0 ? void 0 : _f.trim()) || '';
        if (!text) {
            throw new error_mapper_1.ServiceError('INTERNAL', 'Z.ai returned an empty response.');
        }
        return text;
    }
    async describeMedia(mediaUrls) {
        if (!mediaUrls.length) {
            throw new error_mapper_1.ServiceError('VALIDATION_ERROR', 'No media provided — send { "imageUrl": "..." } or { "mediaUrls": [...] }');
        }
        const description = await this.analyzeMedia(mediaUrls);
        if (!description) {
            throw new error_mapper_1.ServiceError('PLATFORM_NOT_CONFIGURED', 'Image scanning unavailable — check that ZAI_API_KEY is set and the media URL is publicly reachable');
        }
        return { description };
    }
    async analyzeMedia(mediaUrls) {
        var _a;
        if (!mediaUrls.length)
            return null;
        if (!this.hasZaiKeys) {
            this.logger.warn('analyzeMedia: no ZAI keys configured — skipping VLM stage (text-only generation)');
            return null;
        }
        const parts = [
            {
                type: 'text',
                text: 'You are a social-media content analyst. Describe the attached ' +
                    'image(s)/video(s) in 4-6 short bullet points: the subject, the ' +
                    'mood, key visual elements, colors, and any text/logos visible. For ' +
                    'a video, also summarize the sequence of events and any speech ' +
                    'themes. Be concrete and factual — this description will be used to ' +
                    'write platform-specific social posts. Do NOT write the posts ' +
                    'themselves; only describe what you see.',
            },
        ];
        let attached = 0;
        for (const url of [...new Set(mediaUrls)].slice(0, 4)) {
            const isVideo = /\.(mp4|avi|mov|webm|mkv|flv)([?#]|$)/i.test(url);
            if (isVideo) {
                const absolute = this.resolvePublicMediaUrl(url);
                if (!absolute) {
                    this.logger.warn(`analyzeMedia: video ${url} is not publicly resolvable — skipping (set PUBLIC_APP_URL)`);
                    continue;
                }
                parts.push({ type: 'video_url', video_url: { url: absolute } });
                attached += 1;
                continue;
            }
            const local = (0, uploads_dir_1.readLocalUploadFile)(url);
            const remote = local ? null : await this.fetchRemoteMedia(url);
            const buf = local !== null && local !== void 0 ? local : remote === null || remote === void 0 ? void 0 : remote.buffer;
            const mime = (_a = remote === null || remote === void 0 ? void 0 : remote.mime) !== null && _a !== void 0 ? _a : this.guessMime(url);
            if (!buf || !mime) {
                this.logger.warn(`analyzeMedia: image ${url} unreadable — skipping this file`);
                continue;
            }
            parts.push({
                type: 'image_url',
                image_url: { url: `data:${mime};base64,${buf.toString('base64')}` },
            });
            attached += 1;
        }
        if (attached === 0) {
            this.logger.warn(`analyzeMedia: no analyzable media out of ${mediaUrls.length} URLs — skipping VLM stage`);
            return null;
        }
        const messages = [
            {
                role: 'assistant',
                content: 'Output only text, no markdown.',
            },
            {
                role: 'user',
                content: parts,
            },
        ];
        try {
            return await this.callZai({
                model: resolveZaiVlmModel(),
                messages,
                thinking: { type: 'disabled' },
                temperature: 0.4,
                max_tokens: 800,
            });
        }
        catch (e) {
            this.logger.warn(`VLM stage failed on all Z.ai keys (${e instanceof Error ? e.message : String(e)}); continuing with text only`);
            return null;
        }
    }
    guessMime(url) {
        const clean = url.split(/[?#]/)[0].toLowerCase();
        if (clean.endsWith('.jpg') || clean.endsWith('.jpeg'))
            return 'image/jpeg';
        if (clean.endsWith('.png'))
            return 'image/png';
        if (clean.endsWith('.gif'))
            return 'image/gif';
        if (clean.endsWith('.webp'))
            return 'image/webp';
        return null;
    }
    resolvePublicMediaUrl(url) {
        if (/^https?:\/\//i.test(url))
            return url;
        const base = (process.env.PUBLIC_APP_URL || '').trim().replace(/\/+$/, '');
        if (!base)
            return null;
        return `${base}${url.startsWith('/') ? '' : '/'}${url}`;
    }
    async fetchRemoteMedia(url) {
        var _a, _b;
        const absolute = this.resolvePublicMediaUrl(url);
        if (!absolute)
            return null;
        try {
            const resp = await fetch(absolute, {
                signal: AbortSignal.timeout(15000),
                headers: {
                    'ngrok-skip-browser-warning': 'true',
                },
            });
            if (!resp.ok) {
                this.logger.warn(`analyzeMedia: HTTP ${resp.status} downloading media ${url}`);
                return null;
            }
            const mime = ((_b = (_a = resp.headers.get('content-type')) === null || _a === void 0 ? void 0 : _a.split(';')[0]) === null || _b === void 0 ? void 0 : _b.trim()) ||
                this.guessMime(url) ||
                '';
            if (!mime.startsWith('image/'))
                return null;
            const ab = await resp.arrayBuffer();
            if (ab.byteLength === 0 || ab.byteLength > 15 * 1024 * 1024) {
                this.logger.warn(`analyzeMedia: media ${url} skipped (${ab.byteLength} bytes)`);
                return null;
            }
            return { buffer: Buffer.from(ab), mime };
        }
        catch (e) {
            this.logger.warn(`analyzeMedia: download failed for ${url}: ${e instanceof Error ? e.message : String(e)}`);
            return null;
        }
    }
    async generatePerPlatformContent(input) {
        if (!input.platforms.length) {
            throw new error_mapper_1.ServiceError('VALIDATION_ERROR', 'No platforms selected');
        }
        const mediaDescription = await this.analyzeMedia(input.mediaUrls);
        const cleanDescription = this.stripHtml(input.description);
        const platformGuidance = input.platforms
            .map((p) => `- ${p}: ${this.platformGuidance(p)}`)
            .join('\n');
        const prompt = `You are an expert social-media copywriter. Write a UNIQUE post for EACH ` +
            `of the following platforms, tailored to that platform's style, length, ` +
            `and audience. Do NOT copy-paste the same text across platforms.\n\n` +
            `USER'S DRAFT\n` +
            `Title: ${input.title}\n` +
            `Summary: ${input.summary}\n` +
            `Description: ${cleanDescription}\n\n` +
            (mediaDescription
                ? `MEDIA ANALYSIS (what the attached image/video shows)\n${mediaDescription}\n\n`
                : '') +
            `PLATFORMS + GUIDANCE\n${platformGuidance}\n\n` +
            `Return a JSON object with EXACTLY these keys (one per platform id ` +
            `listed above) and no other keys. Each value is { "title": string, ` +
            `"body": string, "tags": string[] }. "title" is a platform-specific ` +
            `headline (≤100 chars) — write "" (empty string) for platforms that ` +
            `have no separate title field. Tags are bare tokens WITHOUT the '#'. ` +
            `Respect each platform's character limit in the body. Example shape:\n` +
            `{"TWITTER":{"title":"","body":"...","tags":["webdev","buildinpublic"]},` +
            `"YOUTUBE":{"title":"...","body":"...","tags":["tech","tutorial"]}}\n\n` +
            `Return ONLY the JSON object, no markdown fences, no commentary.`;
        let raw = null;
        let writer = 'gemini';
        try {
            raw = await this.callGemini([{ text: prompt }], { temperature: 0.85, maxOutputTokens: 4096, json: true });
        }
        catch (geminiErr) {
            const geminiMsg = geminiErr instanceof Error ? geminiErr.message : String(geminiErr);
            this.logger.warn(`Gemini writer failed (${geminiMsg}); falling back to GLM ${resolveZaiTextModel()}`);
            if (!this.hasZaiKeys) {
                throw geminiErr;
            }
            try {
                writer = 'glm';
                raw = await this.callZai(this.buildZaiWriterRequest(prompt));
            }
            catch (glmErr) {
                const glmMsg = glmErr instanceof Error ? glmErr.message : String(glmErr);
                throw new error_mapper_1.ServiceError('INTERNAL', `All AI writers failed. Gemini: ${geminiMsg} | GLM ${resolveZaiTextModel()}: ${glmMsg}`);
            }
        }
        if (raw === null) {
            throw new error_mapper_1.ServiceError('INTERNAL', 'AI writer returned no content.');
        }
        return this.parseContentMap(raw, input.platforms, writer);
    }
    buildZaiWriterRequest(prompt) {
        return {
            model: resolveZaiTextModel(),
            messages: [
                {
                    role: 'assistant',
                    content: 'Output only text, no markdown.',
                },
                {
                    role: 'user',
                    content: prompt,
                },
            ],
            thinking: { type: 'disabled' },
            temperature: 0.85,
            max_tokens: 4096,
        };
    }
    platformGuidance(platform) {
        switch (platform) {
            case 'TWITTER':
            case 'TWITTER_COOKIE':
                return 'X/Twitter: punchy, ≤280 chars, 1-2 hashtags, conversational, hook in the first line, no separate title (title="")';
            case 'LINKEDIN':
                return 'LinkedIn: professional, narrative, ≤3000 chars, max 3 hashtags, thought-leadership tone, no separate title (title="")';
            case 'DISCORD':
                return 'Discord: casual, community-friendly, ≤2000 chars, can use emoji, max 2 hashtags, no separate title (title="")';
            case 'DEVTO':
                return 'Dev.to: developer-focused, markdown allowed, intro hook + value, max 4 tags, SEO-friendly title ≤100 chars';
            case 'TELEGRAM':
                return 'Telegram: concise broadcast style, ≤1000 chars, 2-3 hashtags, clean formatting, no separate title (title="")';
            case 'BLUESKY':
                return 'Bluesky: ≤300 chars, friendly/indie tone, 1-2 hashtags, link-friendly, no separate title (title="")';
            case 'FACEBOOK':
                return 'Facebook: warm, story-driven, ≤500 chars works best, 2-3 hashtags, no separate title (title="")';
            case 'INSTAGRAM':
                return 'Instagram: visual-first caption, ≤2200 chars, 5-10 hashtags at the end, emoji-friendly, no separate title (title="")';
            case 'YOUTUBE':
                return 'YouTube: title ≤100 chars (SEO-friendly), description ≤5000 chars with SEO first 2 lines, 3-5 tags';
            case 'THREADS':
                return 'Threads: conversational, ≤500 chars, 0-2 hashtags, intimate tone, no separate title (title="")';
            default:
                return 'Write an engaging post tailored to this platform';
        }
    }
    parseContentMap(raw, platforms, writer) {
        let parsed;
        try {
            parsed = JSON.parse(this.extractJson(raw));
        }
        catch (_a) {
            throw new error_mapper_1.ServiceError('INTERNAL', `${writer === 'gemini' ? 'Gemini' : 'GLM'} returned malformed JSON. Try again.`);
        }
        if (typeof parsed !== 'object' || parsed === null) {
            throw new error_mapper_1.ServiceError('INTERNAL', `${writer === 'gemini' ? 'Gemini' : 'GLM'} returned a non-object response`);
        }
        const result = {};
        const obj = parsed;
        for (const p of platforms) {
            const entry = obj[p];
            if (!entry || typeof entry !== 'object')
                continue;
            const e = entry;
            const body = typeof e.body === 'string' ? e.body.trim() : '';
            const title = typeof e.title === 'string' ? e.title.trim().slice(0, 100) : '';
            const tags = Array.isArray(e.tags)
                ? e.tags.map((t) => String(t).trim().replace(/^#/, '')).filter(Boolean)
                : [];
            if (body) {
                result[p] = { title, body, tags };
            }
        }
        if (Object.keys(result).length === 0) {
            throw new error_mapper_1.ServiceError('INTERNAL', `${writer === 'gemini' ? 'Gemini' : 'GLM'} did not return any usable platform content`);
        }
        return result;
    }
    extractJson(raw) {
        const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
        return (fenced ? fenced[1] : raw).trim();
    }
    stripHtml(html) {
        return html
            .replace(/<[^>]+>/g, ' ')
            .replace(/&nbsp;/g, ' ')
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/\s+/g, ' ')
            .trim();
    }
    async callGemini(parts, opts = {}) {
        const maxAttempts = resolveGeminiMaxAttempts();
        let lastErr = null;
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
            try {
                return await this.callGeminiOnce(parts, opts);
            }
            catch (e) {
                if (!(e instanceof error_mapper_1.ServiceError))
                    throw e;
                const retryable = e.code === 'INTERNAL' &&
                    (/timed out|Could not reach|503|UNAVAILABLE|429|rate limit/i.test(e.message) ||
                        /high demand|temporarily|please try again/i.test(e.message));
                if (!retryable || attempt === maxAttempts)
                    throw e;
                lastErr = e;
                const backoffMs = 1000 * Math.pow(2, attempt - 1);
                await sleep(backoffMs);
            }
        }
        throw lastErr !== null && lastErr !== void 0 ? lastErr : new error_mapper_1.ServiceError('INTERNAL', 'Gemini call failed.');
    }
    async callGeminiOnce(parts, opts = {}) {
        var _a, _b, _c, _d, _e, _f, _g, _h;
        const url = `${GEMINI_BASE}/${resolveGeminiModel()}:generateContent?key=${encodeURIComponent(this.geminiApiKey)}`;
        const body = {
            contents: [{ role: 'user', parts }],
            generationConfig: Object.assign({ temperature: (_a = opts.temperature) !== null && _a !== void 0 ? _a : 0.8, maxOutputTokens: (_b = opts.maxOutputTokens) !== null && _b !== void 0 ? _b : 2048 }, (opts.json ? { responseMimeType: 'application/json' } : {})),
        };
        let resp;
        const timeoutMs = resolveGeminiTimeoutMs();
        try {
            resp = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
                signal: AbortSignal.timeout(timeoutMs),
            });
        }
        catch (e) {
            const isTimeout = e instanceof Error &&
                (e.name === 'TimeoutError' || e.name === 'AbortError');
            if (isTimeout) {
                throw new error_mapper_1.ServiceError('INTERNAL', `Gemini API request timed out after ${timeoutMs}ms. ` +
                    `This usually means the network can't reach ` +
                    `generativelanguage.googleapis.com (firewall/geo-block) or ` +
                    `Google is slow. Check connectivity and GEMINI_API_KEY, ` +
                    `or raise GEMINI_TIMEOUT_MS.`);
            }
            throw new error_mapper_1.ServiceError('INTERNAL', `Could not reach the Gemini API: ${e instanceof Error ? e.message : String(e)}`);
        }
        let data = null;
        try {
            data = (await resp.json());
        }
        catch (_j) {
        }
        if (!resp.ok) {
            const msg = ((_c = data === null || data === void 0 ? void 0 : data.error) === null || _c === void 0 ? void 0 : _c.message) || `Gemini API returned HTTP ${resp.status}`;
            if (resp.status === 404) {
                throw new error_mapper_1.ServiceError('VALIDATION_ERROR', `Gemini model "${resolveGeminiModel()}" is not available. ` +
                    `Set GEMINI_MODEL in your .env to a current model (e.g. ` +
                    `gemini-3.8-flash). Original error: ${msg}`);
            }
            if (resp.status === 400 && /location is not supported/i.test(msg)) {
                throw new error_mapper_1.ServiceError('VALIDATION_ERROR', `The Gemini API is not available from this server's region ` +
                    `(Google AI Studio geo-restriction). Original error: ${msg}`);
            }
            if (resp.status === 429 || resp.status === 503) {
                throw new error_mapper_1.ServiceError('INTERNAL', `Gemini is temporarily unavailable (HTTP ${resp.status}): ${msg}`);
            }
            throw new error_mapper_1.ServiceError(resp.status >= 400 && resp.status < 500 ? 'VALIDATION_ERROR' : 'INTERNAL', `Gemini error: ${msg}`);
        }
        if ((_d = data === null || data === void 0 ? void 0 : data.promptFeedback) === null || _d === void 0 ? void 0 : _d.blockReason) {
            throw new error_mapper_1.ServiceError('VALIDATION_ERROR', `Gemini blocked the request: ${data.promptFeedback.blockReason}`);
        }
        const text = ((_h = (_g = (_f = (_e = data === null || data === void 0 ? void 0 : data.candidates) === null || _e === void 0 ? void 0 : _e[0]) === null || _f === void 0 ? void 0 : _f.content) === null || _g === void 0 ? void 0 : _g.parts) === null || _h === void 0 ? void 0 : _h.map((p) => p.text || '').join('')) || '';
        if (!text.trim()) {
            throw new error_mapper_1.ServiceError('INTERNAL', 'Gemini returned an empty response. Try again.');
        }
        return text;
    }
};
exports.AiService = AiService;
exports.AiService = AiService = AiService_1 = tslib_1.__decorate([
    (0, common_1.Injectable)()
], AiService);
//# sourceMappingURL=ai.service.js.map