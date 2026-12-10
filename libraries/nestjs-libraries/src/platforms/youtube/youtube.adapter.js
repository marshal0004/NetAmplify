"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.YouTubeAdapter = void 0;
exports.resolveVideoUrl = resolveVideoUrl;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const adapter_interface_1 = require("../adapter.interface");
const uploads_dir_1 = require("../../services/uploads-dir");
const GOOGLE_AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const YOUTUBE_API_BASE = 'https://www.googleapis.com/youtube/v3';
const YOUTUBE_UPLOAD_BASE = 'https://www.googleapis.com/upload/youtube/v3';
const YOUTUBE_SCOPES = [
    'https://www.googleapis.com/auth/youtube.upload',
    'https://www.googleapis.com/auth/youtube.readonly',
];
const YOUTUBE_TITLE_LIMIT = 100;
const YOUTUBE_DESC_LIMIT = 5000;
const YOUTUBE_TAGS_LIMIT = 500;
const YOUTUBE_MAX_TAGS = 10;
let YouTubeAdapter = class YouTubeAdapter {
    constructor() {
        this.platform = 'YOUTUBE';
        this.name = 'YouTube';
        this.toolTip = 'Connect your YouTube channel (Google OAuth)';
        this.kind = 'OAUTH';
    }
    configured() {
        return Boolean(process.env.YOUTUBE_CLIENT_ID && process.env.YOUTUBE_CLIENT_SECRET);
    }
    getAuthUrl(pkce, state, redirectUri) {
        const clientId = process.env.YOUTUBE_CLIENT_ID;
        if (!clientId) {
            throw new Error('YouTube adapter not configured (missing YOUTUBE_CLIENT_ID). ' +
                'Add YOUTUBE_CLIENT_ID + YOUTUBE_CLIENT_SECRET to .env. ' +
                'Create an OAuth 2.0 Client ID (Web application type) in Google Cloud Console.');
        }
        const params = new URLSearchParams({
            client_id: clientId,
            redirect_uri: redirectUri,
            response_type: 'code',
            scope: YOUTUBE_SCOPES.join(' '),
            state,
            code_challenge: pkce.code_challenge,
            code_challenge_method: pkce.code_challenge_method,
            access_type: 'offline',
            prompt: 'consent',
        });
        return `${GOOGLE_AUTHORIZE_URL}?${params.toString()}`;
    }
    async exchangeCode(code, pkce, redirectUri) {
        const clientId = process.env.YOUTUBE_CLIENT_ID;
        const clientSecret = process.env.YOUTUBE_CLIENT_SECRET;
        if (!clientId || !clientSecret) {
            throw new adapter_interface_1.PublishError('AUTH', 'YouTube adapter not configured (missing YOUTUBE_CLIENT_ID or YOUTUBE_CLIENT_SECRET)');
        }
        const body = new URLSearchParams({
            grant_type: 'authorization_code',
            code,
            redirect_uri: redirectUri,
            client_id: clientId,
            client_secret: clientSecret,
            code_verifier: pkce.code_verifier,
        });
        const resp = await fetch(GOOGLE_TOKEN_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: body.toString(),
        });
        if (resp.status === 401 || resp.status === 400) {
            const text = await resp.text();
            throw new adapter_interface_1.PublishError('AUTH', `YouTube code exchange failed: ${text}`);
        }
        if (!resp.ok) {
            const text = await resp.text();
            throw new adapter_interface_1.PublishError('NETWORK', `YouTube token exchange failed (${resp.status}): ${text}`);
        }
        const data = (await resp.json());
        if (!data.access_token) {
            throw new adapter_interface_1.PublishError('AUTH', 'YouTube returned no access_token');
        }
        return {
            accessToken: data.access_token,
            refreshToken: data.refresh_token,
            expiresAt: data.expires_in
                ? Math.floor(Date.now() / 1000) + data.expires_in
                : Math.floor(Date.now() / 1000) + 3600,
            scopes: data.scope ? data.scope.split(' ') : YOUTUBE_SCOPES,
        };
    }
    async getIdentity(tokens) {
        const url = new URL(`${YOUTUBE_API_BASE}/channels`);
        url.searchParams.set('part', 'snippet');
        url.searchParams.set('mine', 'true');
        const resp = await fetch(url.toString(), {
            headers: { Authorization: `Bearer ${tokens.accessToken}` },
        });
        if (resp.status === 401) {
            throw new adapter_interface_1.PublishError('AUTH', 'YouTube access token invalid or expired');
        }
        if (resp.status === 403) {
            const text = await resp.text();
            throw new adapter_interface_1.PublishError('AUTH', `YouTube forbidden: ${text}. The YouTube Data API v3 may not be enabled ` +
                `in the Google Cloud project, or the OAuth consent screen is in testing ` +
                `(add the user as a test user).`);
        }
        if (!resp.ok) {
            const text = await resp.text();
            throw new adapter_interface_1.PublishError('NETWORK', `YouTube /channels failed (${resp.status}): ${text}`);
        }
        const data = (await resp.json());
        if (!data.items || data.items.length === 0) {
            throw new adapter_interface_1.PublishError('AUTH', 'YouTube returned no channel for this account — the Google account may ' +
                'not have a YouTube channel. Create one at youtube.com first.');
        }
        const channel = data.items[0];
        const username = channel.snippet.customUrl
            ? `@${channel.snippet.customUrl}`
            : channel.snippet.title || `YouTube channel ${channel.id}`;
        return {
            id: channel.id,
            username,
        };
    }
    async refresh(tokens) {
        var _a;
        const clientId = process.env.YOUTUBE_CLIENT_ID;
        const clientSecret = process.env.YOUTUBE_CLIENT_SECRET;
        if (!clientId || !clientSecret) {
            throw new adapter_interface_1.PublishError('AUTH', 'YouTube adapter not configured (missing client credentials)');
        }
        if (!tokens.refreshToken) {
            throw new adapter_interface_1.PublishError('AUTH', 'Cannot refresh YouTube token: no refresh_token stored. User must reconnect ' +
                '(the prior OAuth flow may not have requested offline access).');
        }
        const body = new URLSearchParams({
            grant_type: 'refresh_token',
            refresh_token: tokens.refreshToken,
            client_id: clientId,
            client_secret: clientSecret,
        });
        const resp = await fetch(GOOGLE_TOKEN_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: body.toString(),
        });
        if (resp.status === 401 || resp.status === 400) {
            throw new adapter_interface_1.PublishError('AUTH', 'YouTube refresh token invalid or revoked — user must reconnect');
        }
        if (!resp.ok) {
            const text = await resp.text();
            throw new adapter_interface_1.PublishError('NETWORK', `YouTube token refresh failed (${resp.status}): ${text}`);
        }
        const data = (await resp.json());
        if (!data.access_token) {
            throw new adapter_interface_1.PublishError('NETWORK', 'YouTube refresh returned no access_token');
        }
        return {
            accessToken: data.access_token,
            refreshToken: tokens.refreshToken,
            expiresAt: data.expires_in
                ? Math.floor(Date.now() / 1000) + data.expires_in
                : Math.floor(Date.now() / 1000) + 3600,
            scopes: data.scope ? data.scope.split(' ') : (_a = tokens.scopes) !== null && _a !== void 0 ? _a : YOUTUBE_SCOPES,
        };
    }
    async refreshCredentials(credentials) {
        var _a, _b;
        const creds = credentials;
        if (!creds.accessToken) {
            throw new adapter_interface_1.PublishError('AUTH', 'Cannot refresh YouTube token: no access token');
        }
        const nowSec = Math.floor(Date.now() / 1000);
        if (creds.expiresAt && creds.expiresAt - nowSec > 300) {
            return credentials;
        }
        const refreshed = await this.refresh({
            accessToken: creds.accessToken,
            refreshToken: creds.refreshToken,
            expiresAt: creds.expiresAt,
            scopes: creds.scopes,
        });
        return Object.assign(Object.assign({}, creds), { accessToken: refreshed.accessToken, refreshToken: (_a = refreshed.refreshToken) !== null && _a !== void 0 ? _a : creds.refreshToken, expiresAt: refreshed.expiresAt, scopes: (_b = refreshed.scopes) !== null && _b !== void 0 ? _b : creds.scopes });
    }
    async publish(credentials, formatted) {
        var _a, _b;
        const creds = credentials;
        if (!creds.accessToken) {
            throw new adapter_interface_1.PublishError('AUTH', 'YouTube access token missing — user must reconnect');
        }
        const rawMediaUrl = (_a = formatted.options) === null || _a === void 0 ? void 0 : _a.imageUrl;
        if (!rawMediaUrl || typeof rawMediaUrl !== 'string') {
            throw new adapter_interface_1.PublishError('VALIDATION', 'YouTube posts require a video. Upload a video (.mp4, .webm, or .mov) in the ' +
                'PostCard editor. YouTube Data API v3 has no text-only or image post endpoint.');
        }
        if (!(0, uploads_dir_1.isVideoMedia)(rawMediaUrl)) {
            throw new adapter_interface_1.PublishError('VALIDATION', `YouTube requires a VIDEO file (.mp4/.webm/.mov). The PostCard media URL is not ` +
                `a video: ${rawMediaUrl}. Upload a video instead of an image.`);
        }
        const opt = ((_b = formatted.options) !== null && _b !== void 0 ? _b : {});
        const overrideTitle = typeof opt.title === 'string' && opt.title.trim().length > 0 ? opt.title.trim() : formatted.title;
        const overrideDescription = typeof opt.description === 'string' && opt.description.trim().length > 0
            ? opt.description.trim()
            : null;
        const overrideTags = Array.isArray(opt.tags) ? opt.tags.map(String) : null;
        const overrideCategory = typeof opt.categoryId === 'string' && opt.categoryId.trim().length > 0
            ? opt.categoryId.trim()
            : null;
        const overridePrivacy = typeof opt.privacyStatus === 'string' &&
            ['public', 'unlisted', 'private'].includes(opt.privacyStatus)
            ? opt.privacyStatus
            : null;
        const overrideMadeForKids = typeof opt.madeForKids === 'boolean' ? opt.madeForKids : null;
        const title = truncate(overrideTitle, YOUTUBE_TITLE_LIMIT) || 'Untitled';
        const description = overrideDescription
            ? truncate(overrideDescription, YOUTUBE_DESC_LIMIT)
            : buildDescription(formatted, YOUTUBE_DESC_LIMIT);
        const tags = buildTags(overrideTags !== null && overrideTags !== void 0 ? overrideTags : formatted.hashtags, YOUTUBE_TAGS_LIMIT, YOUTUBE_MAX_TAGS);
        const initiateUrl = new URL(`${YOUTUBE_UPLOAD_BASE}/videos`);
        initiateUrl.searchParams.set('uploadType', 'resumable');
        initiateUrl.searchParams.set('part', 'snippet,status');
        const metadataPayload = {
            snippet: {
                title,
                description,
                tags,
                categoryId: overrideCategory !== null && overrideCategory !== void 0 ? overrideCategory : '22',
            },
            status: {
                privacyStatus: overridePrivacy !== null && overridePrivacy !== void 0 ? overridePrivacy : 'public',
                selfDeclaredMadeForKids: overrideMadeForKids !== null && overrideMadeForKids !== void 0 ? overrideMadeForKids : false,
            },
        };
        const initiateResp = await fetch(initiateUrl.toString(), {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${creds.accessToken}`,
                'Content-Type': 'application/json',
                'X-Upload-Content-Type': 'video/*',
            },
            body: JSON.stringify(metadataPayload),
        });
        if (initiateResp.status === 401) {
            throw new adapter_interface_1.PublishError('AUTH', 'YouTube access token expired — user must reconnect');
        }
        if (initiateResp.status === 403) {
            const text = await initiateResp.text();
            throw new adapter_interface_1.PublishError('AUTH', `YouTube upload forbidden: ${text}. The YouTube Data API v3 may not be enabled ` +
                `or the OAuth consent screen is in testing (add the user as a test user).`);
        }
        if (initiateResp.status === 429) {
            throw new adapter_interface_1.PublishError('RATE', 'YouTube API quota exceeded (10,000 units/day) — try again tomorrow');
        }
        if (!initiateResp.ok) {
            const text = await initiateResp.text();
            throw new adapter_interface_1.PublishError('NETWORK', `YouTube resumable initiate failed (${initiateResp.status}): ${text}`);
        }
        const sessionUri = initiateResp.headers.get('location');
        if (!sessionUri) {
            throw new adapter_interface_1.PublishError('NETWORK', 'YouTube resumable initiate returned no Location header (session URI)');
        }
        let videoBytes;
        let videoMime;
        const localFile = (0, uploads_dir_1.readLocalUploadFile)(rawMediaUrl);
        if (localFile) {
            videoBytes = localFile.buffer.slice(localFile.byteOffset, localFile.byteOffset + localFile.byteLength);
            videoMime = inferMimeFromUrl(rawMediaUrl) || 'video/mp4';
        }
        else {
            const resolvedVideoUrl = resolveVideoUrl(rawMediaUrl);
            try {
                const videoResp = await fetch(resolvedVideoUrl, {
                    headers: { 'ngrok-skip-browser-warning': 'skip' },
                });
                if (!videoResp.ok) {
                    throw new adapter_interface_1.PublishError('NETWORK', `Could not fetch video bytes from ${resolvedVideoUrl} (${videoResp.status})`);
                }
                videoBytes = await videoResp.arrayBuffer();
                videoMime =
                    videoResp.headers.get('content-type') ||
                        inferMimeFromUrl(resolvedVideoUrl) ||
                        'video/mp4';
            }
            catch (e) {
                if (e instanceof adapter_interface_1.PublishError)
                    throw e;
                throw new adapter_interface_1.PublishError('NETWORK', `Failed to fetch video bytes from ${resolvedVideoUrl}: ${e instanceof Error ? e.message : String(e)}`);
            }
        }
        if (videoBytes.byteLength === 0) {
            throw new adapter_interface_1.PublishError('VALIDATION', `Video file is empty (0 bytes)`);
        }
        const uploadResp = await fetch(sessionUri, {
            method: 'PUT',
            headers: { 'Content-Type': videoMime },
            body: videoBytes,
        });
        if (uploadResp.status === 401) {
            throw new adapter_interface_1.PublishError('AUTH', 'YouTube access token expired during upload');
        }
        if (uploadResp.status === 413) {
            throw new adapter_interface_1.PublishError('VALIDATION', 'Video file too large — YouTube limit is 256MB. Compress or trim the video.');
        }
        if (!uploadResp.ok) {
            const text = await uploadResp.text();
            throw new adapter_interface_1.PublishError('NETWORK', `YouTube resumable upload failed (${uploadResp.status}): ${text}`);
        }
        const uploadData = (await uploadResp.json());
        if (uploadData.error) {
            throw new adapter_interface_1.PublishError('VALIDATION', `YouTube rejected video: ${uploadData.error.message}`);
        }
        if (!uploadData.id) {
            throw new adapter_interface_1.PublishError('NETWORK', 'YouTube upload returned no video id');
        }
        return {
            id: uploadData.id,
            url: `https://youtu.be/${uploadData.id}`,
        };
    }
};
exports.YouTubeAdapter = YouTubeAdapter;
exports.YouTubeAdapter = YouTubeAdapter = tslib_1.__decorate([
    (0, common_1.Injectable)()
], YouTubeAdapter);
function resolveVideoUrl(url) {
    if (!url.includes('localhost') && !url.includes('127.0.0.1')) {
        return url;
    }
    const publicAppUrl = process.env.PUBLIC_APP_URL;
    if (!publicAppUrl) {
        return url;
    }
    try {
        const parsed = new URL(url);
        const publicParsed = new URL(publicAppUrl);
        return `${publicParsed.protocol}//${publicParsed.host}${parsed.pathname}${parsed.search}`;
    }
    catch (_a) {
        return url;
    }
}
function truncate(s, max) {
    if (!s)
        return '';
    return s.length > max ? s.slice(0, max - 1) + '…' : s;
}
function buildDescription(formatted, limit) {
    const urlLine = formatted.url ? `\n\n${formatted.url}` : '';
    const raw = `${formatted.body}${urlLine}`;
    return truncate(raw, limit);
}
function buildTags(hashtags, totalLimit, maxCount) {
    if (!hashtags || hashtags.length === 0)
        return [];
    const cleaned = hashtags
        .map((t) => t.toLowerCase().replace(/[^a-z0-9]/g, ''))
        .filter((t) => t.length > 0 && t.length <= 100)
        .slice(0, maxCount);
    const result = [];
    let total = 0;
    for (const t of cleaned) {
        if (total + t.length > totalLimit)
            break;
        result.push(t);
        total += t.length;
    }
    return result;
}
function inferMimeFromUrl(url) {
    try {
        const path = new URL(url).pathname.toLowerCase();
        if (path.endsWith('.mp4'))
            return 'video/mp4';
        if (path.endsWith('.webm'))
            return 'video/webm';
        if (path.endsWith('.mov'))
            return 'video/quicktime';
        if (path.endsWith('.avi'))
            return 'video/x-msvideo';
        if (path.endsWith('.mkv'))
            return 'video/x-matroska';
        return null;
    }
    catch (_a) {
        return null;
    }
}
//# sourceMappingURL=youtube.adapter.js.map