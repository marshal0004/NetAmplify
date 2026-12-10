"use strict";
var InstagramAdapter_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.InstagramAdapter = void 0;
exports.rewriteLocalhostUrlForMeta = rewriteLocalhostUrlForMeta;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const adapter_interface_1 = require("../adapter.interface");
const uploads_dir_1 = require("../../services/uploads-dir");
const storage_interface_1 = require("../../upload/storage.interface");
const sharp_1 = tslib_1.__importDefault(require("sharp"));
const IG_AUTHORIZE_URL = 'https://www.instagram.com/oauth/authorize';
const IG_TOKEN_URL = 'https://api.instagram.com/oauth/access_token';
const IG_TOKEN_EXCHANGE_URL = 'https://graph.instagram.com/access_token';
const IG_REFRESH_URL = 'https://graph.instagram.com/refresh_access_token';
const IG_PROFILE_URL = 'https://graph.instagram.com/v21.0/me';
const IG_GRAPH_BASE = 'https://graph.instagram.com/v21.0';
const IG_SCOPES = [
    'instagram_business_basic',
    'instagram_business_content_publish',
    'instagram_business_manage_comments',
    'instagram_business_manage_insights',
];
let InstagramAdapter = InstagramAdapter_1 = class InstagramAdapter {
    constructor(_storage) {
        this._storage = _storage;
        this.platform = 'INSTAGRAM';
        this.name = 'Instagram';
        this.toolTip = 'Connect your Instagram account (Standalone — no FB Page needed)';
        this.kind = 'OAUTH';
        this.logger = new common_1.Logger(InstagramAdapter_1.name);
    }
    configured() {
        return Boolean(process.env.INSTAGRAM_APP_ID && process.env.INSTAGRAM_APP_SECRET);
    }
    getAuthUrl(_pkce, state, redirectUri) {
        const appId = process.env.INSTAGRAM_APP_ID;
        if (!appId) {
            throw new Error('Instagram adapter not configured (missing INSTAGRAM_APP_ID). ' +
                'Add INSTAGRAM_APP_ID + INSTAGRAM_APP_SECRET to .env. ' +
                'Use the Instagram App ID from your Meta dashboard ' +
                '(NOT the Facebook App ID).');
        }
        if (!redirectUri.startsWith('https://')) {
            throw new Error(`Instagram Standalone OAuth requires an HTTPS redirect URI. ` +
                `Got: ${redirectUri}. Set PUBLIC_APP_URL to an HTTPS URL ` +
                `(e.g. https://your-tunnel.ngrok-free.app) and restart the backend.`);
        }
        const params = new URLSearchParams({
            client_id: appId,
            redirect_uri: redirectUri,
            state,
            scope: IG_SCOPES.join(','),
            response_type: 'code',
        });
        return `${IG_AUTHORIZE_URL}?${params.toString()}`;
    }
    async exchangeCode(code, _pkce, redirectUri) {
        var _a, _b, _c, _d, _e, _f, _g, _h, _j;
        const appId = process.env.INSTAGRAM_APP_ID;
        const appSecret = process.env.INSTAGRAM_APP_SECRET;
        if (!appId || !appSecret) {
            throw new adapter_interface_1.PublishError('AUTH', 'Instagram adapter not configured (missing INSTAGRAM_APP_ID or INSTAGRAM_APP_SECRET)');
        }
        const cleanCode = code.replace(/#_$/, '');
        const tokenResp = await fetch(IG_TOKEN_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                client_id: appId,
                client_secret: appSecret,
                grant_type: 'authorization_code',
                redirect_uri: redirectUri,
                code: cleanCode,
            }).toString(),
        });
        if (!tokenResp.ok) {
            const text = await tokenResp.text();
            throw new adapter_interface_1.PublishError('AUTH', `Instagram code exchange failed (${tokenResp.status}): ${text}`);
        }
        const tokenData = (await tokenResp.json());
        const shortAccessToken = (_a = tokenData.access_token) !== null && _a !== void 0 ? _a : (_c = (_b = tokenData.data) === null || _b === void 0 ? void 0 : _b[0]) === null || _c === void 0 ? void 0 : _c.access_token;
        const igUserIdFromToken = (_d = tokenData.user_id) !== null && _d !== void 0 ? _d : (_f = (_e = tokenData.data) === null || _e === void 0 ? void 0 : _e[0]) === null || _f === void 0 ? void 0 : _f.user_id;
        const shortExpiresIn = (_g = tokenData.expires_in) !== null && _g !== void 0 ? _g : (_j = (_h = tokenData.data) === null || _h === void 0 ? void 0 : _h[0]) === null || _j === void 0 ? void 0 : _j.expires_in;
        if (!shortAccessToken) {
            throw new adapter_interface_1.PublishError('AUTH', 'Instagram returned no access_token');
        }
        if (!igUserIdFromToken) {
            throw new adapter_interface_1.PublishError('AUTH', 'Instagram returned no user_id — the OAuth endpoint may be ' +
                'misconfigured. Ensure you are hitting api.instagram.com/oauth ' +
                '(not facebook.com/dialog/oauth).');
        }
        const longLivedUrl = new URL(IG_TOKEN_EXCHANGE_URL);
        longLivedUrl.searchParams.set('grant_type', 'ig_exchange_token');
        longLivedUrl.searchParams.set('client_secret', appSecret);
        longLivedUrl.searchParams.set('access_token', shortAccessToken);
        const longLivedResp = await fetch(longLivedUrl.toString()).catch(() => null);
        if (longLivedResp && longLivedResp.ok) {
            const longLived = (await longLivedResp.json());
            if (longLived.access_token) {
                return {
                    accessToken: longLived.access_token,
                    expiresAt: longLived.expires_in
                        ? Math.floor(Date.now() / 1000) + longLived.expires_in
                        : Math.floor(Date.now() / 1000) + 60 * 24 * 3600,
                    scopes: IG_SCOPES,
                };
            }
        }
        return {
            accessToken: shortAccessToken,
            expiresAt: shortExpiresIn
                ? Math.floor(Date.now() / 1000) + shortExpiresIn
                : Math.floor(Date.now() / 1000) + 3600,
            scopes: IG_SCOPES,
        };
    }
    async getIdentity(tokens) {
        var _a;
        const fields = 'user_id,id,username,name,profile_picture_url,account_type';
        const profileResp = await fetch(`${IG_PROFILE_URL}?fields=${fields}&access_token=${encodeURIComponent(tokens.accessToken)}`);
        if (profileResp.status === 401) {
            throw new adapter_interface_1.PublishError('AUTH', 'Instagram access token invalid or expired');
        }
        if (!profileResp.ok) {
            const text = await profileResp.text();
            throw new adapter_interface_1.PublishError('NETWORK', `Instagram /me failed (${profileResp.status}): ${text}`);
        }
        const profile = (await profileResp.json());
        const accountId = (_a = profile.user_id) !== null && _a !== void 0 ? _a : profile.id;
        if (!accountId) {
            throw new adapter_interface_1.PublishError('NETWORK', 'Instagram /me returned no id');
        }
        const username = profile.username
            ? `@${profile.username}`
            : `IG account ${accountId}`;
        if (profile.account_type && profile.account_type === 'PERSONAL') {
            throw new adapter_interface_1.PublishError('VALIDATION', `Instagram account "${profile.username}" is a PERSONAL account. ` +
                `Convert it to a Business or Creator account in the Instagram app ` +
                `(Settings → Account type and tools → Switch to professional account) ` +
                `to enable posting via the API.`);
        }
        return {
            id: accountId,
            username,
        };
    }
    async refresh(tokens) {
        var _a;
        if (!tokens.accessToken) {
            throw new adapter_interface_1.PublishError('AUTH', 'Cannot refresh: no access token present');
        }
        const refreshUrl = new URL(IG_REFRESH_URL);
        refreshUrl.searchParams.set('grant_type', 'ig_refresh_token');
        refreshUrl.searchParams.set('access_token', tokens.accessToken);
        const resp = await fetch(refreshUrl.toString());
        if (resp.status === 401) {
            throw new adapter_interface_1.PublishError('AUTH', 'Instagram token expired past refresh window — user must reconnect');
        }
        if (!resp.ok) {
            const text = await resp.text();
            throw new adapter_interface_1.PublishError('NETWORK', `Instagram token refresh failed (${resp.status}): ${text}`);
        }
        const data = (await resp.json());
        if (!data.access_token) {
            throw new adapter_interface_1.PublishError('NETWORK', 'Instagram refresh returned no access_token');
        }
        return {
            accessToken: data.access_token,
            expiresAt: data.expires_in
                ? Math.floor(Date.now() / 1000) + data.expires_in
                : Math.floor(Date.now() / 1000) + 60 * 24 * 3600,
            scopes: (_a = tokens.scopes) !== null && _a !== void 0 ? _a : IG_SCOPES,
        };
    }
    async refreshCredentials(credentials) {
        var _a;
        const creds = credentials;
        if (!creds.accessToken) {
            throw new adapter_interface_1.PublishError('AUTH', 'Cannot refresh Instagram token: no access token');
        }
        if (!creds.expiresAt) {
            return credentials;
        }
        const nowSec = Math.floor(Date.now() / 1000);
        if (creds.expiresAt - nowSec > 24 * 3600) {
            return credentials;
        }
        const refreshed = await this.refresh({
            accessToken: creds.accessToken,
            expiresAt: creds.expiresAt,
            scopes: creds.scopes,
        });
        return Object.assign(Object.assign({}, creds), { accessToken: refreshed.accessToken, expiresAt: refreshed.expiresAt, scopes: (_a = refreshed.scopes) !== null && _a !== void 0 ? _a : creds.scopes });
    }
    async publish(credentials, formatted) {
        var _a, _b;
        const creds = credentials;
        if (!creds.accessToken) {
            throw new adapter_interface_1.PublishError('AUTH', 'Instagram access token missing — user must reconnect');
        }
        const igUserId = creds.igUserId ||
            creds.userId ||
            creds.memberId ||
            '';
        if (!igUserId) {
            throw new adapter_interface_1.PublishError('AUTH', 'Instagram account ID missing from credentials — user must reconnect');
        }
        const rawMediaUrl = (_a = formatted.options) === null || _a === void 0 ? void 0 : _a.imageUrl;
        if (!rawMediaUrl) {
            throw new adapter_interface_1.PublishError('VALIDATION', 'Instagram posts require media (image or video). Upload an image or video in the PostCard editor.');
        }
        const isVideo = (0, uploads_dir_1.isVideoMedia)(rawMediaUrl);
        const mediaUrl = await (0, uploads_dir_1.ensurePublicMediaUrl)(rawMediaUrl);
        let publishMediaUrl = mediaUrl;
        if (!isVideo) {
            const normalized = await normalizeInstagramImage(mediaUrl, this._storage);
            if (normalized) {
                publishMediaUrl = normalized;
                this.logger.log(`Padded IG image to a supported aspect ratio → ${normalized}`);
            }
        }
        else {
            const videoDimensions = await readVideoDimensions(mediaUrl, this.logger);
            if (videoDimensions !== null) {
                const { width, height } = videoDimensions;
                const ratio = width / height;
                const IG_REEL_MIN_RATIO = 0.01;
                const IG_REEL_MAX_RATIO = 10;
                const IG_REEL_MAX_WIDTH = 1920;
                if (ratio < IG_REEL_MIN_RATIO || ratio > IG_REEL_MAX_RATIO) {
                    throw new adapter_interface_1.PublishError('VALIDATION', `Instagram REELS requires an aspect ratio between 0.01:1 and 10:1 ` +
                        `(9:16 vertical is recommended); the provided video is ` +
                        `${width}x${height}px (${ratio.toFixed(3)}:1) and cannot be published. ` +
                        `Re-encode the video to fit (e.g. \`ffmpeg -i in.mp4 -vf "scale=1080:-2" ` +
                        `-c:v libx264 -crf 23 out.mp4\` for 9:16).`);
                }
                if (width > IG_REEL_MAX_WIDTH) {
                    throw new adapter_interface_1.PublishError('VALIDATION', `Instagram REELS allows a maximum of ${IG_REEL_MAX_WIDTH} horizontal ` +
                        `pixels; the provided video is ${width}x${height}px. Downscale it ` +
                        `(e.g. \`ffmpeg -i in.mp4 -vf "scale=1920:-2" -c:v libx264 -crf 23 out.mp4\`).`);
                }
            }
            else {
                this.logger.warn(`Could not determine IG REELS video dimensions for ${mediaUrl} — ` +
                    `sending the video as-is. Meta may reject it if it falls outside the ` +
                    `reel spec (aspect ratio 0.01:1–10:1, max 1920px wide, 3s–15min, ` +
                    `≤300MB, H.264/HEVC MP4/MOV).`);
            }
        }
        const IG_CAPTION_LIMIT = 2200;
        const optCaption = (_b = formatted.options) === null || _b === void 0 ? void 0 : _b.caption;
        let caption;
        if (typeof optCaption === 'string' && optCaption.trim().length > 0) {
            caption =
                optCaption.length > IG_CAPTION_LIMIT
                    ? optCaption.slice(0, IG_CAPTION_LIMIT - 1) + '…'
                    : optCaption;
        }
        else {
            const tagsLine = formatted.hashtags && formatted.hashtags.length > 0
                ? `\n${formatted.hashtags.map((t) => `#${t}`).join(' ')}`
                : '';
            const urlLine = formatted.url ? `\n${formatted.url}` : '';
            const built = `${formatted.title}\n\n${formatted.body}${urlLine}${tagsLine}`;
            caption =
                built.length > IG_CAPTION_LIMIT ? built.slice(0, IG_CAPTION_LIMIT - 1) + '…' : built;
        }
        const createBody = new URLSearchParams(Object.assign({ caption, access_token: creds.accessToken }, (isVideo
            ? { media_type: 'REELS', video_url: publishMediaUrl }
            : { image_url: publishMediaUrl })));
        const createResp = await fetch(`${IG_GRAPH_BASE}/${igUserId}/media`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: createBody.toString(),
        });
        if (createResp.status === 401) {
            throw new adapter_interface_1.PublishError('AUTH', 'Instagram access token expired — user must reconnect');
        }
        if (createResp.status === 403) {
            const text = await createResp.text();
            throw new adapter_interface_1.PublishError('AUTH', `Instagram permission denied: ${text}. ` +
                `App may need instagram_business_content_publish review ` +
                `or the IG account is not Business/Creator.`);
        }
        if (createResp.status === 429) {
            throw new adapter_interface_1.PublishError('RATE', 'Instagram rate-limited — try again later');
        }
        if (createResp.status >= 400 && createResp.status < 500) {
            const text = await createResp.text();
            throw new adapter_interface_1.PublishError('VALIDATION', `Instagram /media create rejected (${createResp.status}): ${text}`);
        }
        if (!createResp.ok) {
            const text = await createResp.text();
            throw new adapter_interface_1.PublishError('NETWORK', `Instagram /media create failed (${createResp.status}): ${text}`);
        }
        const createData = (await createResp.json());
        if (createData.error) {
            throw new adapter_interface_1.PublishError('VALIDATION', `Instagram rejected media: ${createData.error.message}`);
        }
        if (!createData.id) {
            throw new adapter_interface_1.PublishError('NETWORK', 'Instagram returned no container id');
        }
        const containerId = createData.id;
        if (isVideo) {
            await waitForIgVideoContainer(containerId, creds.accessToken);
        }
        else {
            await new Promise((resolve) => setTimeout(resolve, 3000));
        }
        const publishBody = new URLSearchParams({
            creation_id: containerId,
            access_token: creds.accessToken,
        });
        const publishResp = await fetch(`${IG_GRAPH_BASE}/${igUserId}/media_publish`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: publishBody.toString(),
        });
        if (publishResp.status === 401) {
            throw new adapter_interface_1.PublishError('AUTH', 'Instagram access token expired during publish');
        }
        if (publishResp.status === 429) {
            throw new adapter_interface_1.PublishError('RATE', 'Instagram rate-limited during publish — try again later');
        }
        if (publishResp.status >= 400 && publishResp.status < 500) {
            const text = await publishResp.text();
            throw new adapter_interface_1.PublishError('VALIDATION', `Instagram /media_publish rejected (${publishResp.status}): ${text}`);
        }
        if (!publishResp.ok) {
            const text = await publishResp.text();
            throw new adapter_interface_1.PublishError('NETWORK', `Instagram /media_publish failed (${publishResp.status}): ${text}`);
        }
        const publishData = (await publishResp.json());
        if (publishData.error) {
            throw new adapter_interface_1.PublishError('VALIDATION', `Instagram publish rejected: ${publishData.error.message}`);
        }
        if (!publishData.id) {
            throw new adapter_interface_1.PublishError('NETWORK', 'Instagram returned no post id');
        }
        const permalink = await fetchInstagramPermalink(publishData.id, creds.accessToken, creds.username);
        return {
            id: publishData.id,
            url: permalink,
        };
    }
};
exports.InstagramAdapter = InstagramAdapter;
exports.InstagramAdapter = InstagramAdapter = InstagramAdapter_1 = tslib_1.__decorate([
    (0, common_1.Injectable)(),
    tslib_1.__param(0, (0, common_1.Inject)(storage_interface_1.STORAGE_PROVIDER)),
    tslib_1.__metadata("design:paramtypes", [Object])
], InstagramAdapter);
async function waitForIgVideoContainer(containerId, accessToken) {
    const maxAttempts = 24;
    for (let i = 0; i < maxAttempts; i++) {
        await new Promise((resolve) => setTimeout(resolve, 5000));
        let resp;
        try {
            resp = await fetch(`${IG_GRAPH_BASE}/${containerId}?fields=status_code&access_token=${encodeURIComponent(accessToken)}`);
        }
        catch (_a) {
            continue;
        }
        if (!resp.ok)
            continue;
        const data = (await resp.json().catch(() => ({})));
        const status = data.status_code;
        if (status === 'FINISHED')
            return;
        if (status === 'ERROR') {
            throw new adapter_interface_1.PublishError('VALIDATION', 'Instagram video processing failed (Meta returned status_code=ERROR). ' +
                'Two common causes — check both:\n' +
                '  1. The video exceeds IG reel limits: ≤60s duration, ≤100MB, H.264 mp4 ' +
                '(re-encode with `ffmpeg -i in.mp4 -t 60 -c:v libx264 -crf 23 out.mp4`).\n' +
                '  2. Meta servers could NOT fetch the video from your PUBLIC_APP_URL tunnel. ' +
                'Open the rewritten media URL in an incognito window — if it 404s or shows an ' +
                'ngrok "Visit Site" interstitial, Meta hits the same. Fix: ensure the ngrok ' +
                'tunnel points at the backend (:3000) and /uploads/<filename> is served ' +
                '(express.static in main.ts), and PUBLIC_APP_URL in .env matches the tunnel.');
        }
    }
    throw new adapter_interface_1.PublishError('NETWORK', 'Instagram video processing timed out after 120s — retry the publish.');
}
function rewriteLocalhostUrlForMeta(url) {
    if (url.startsWith('/')) {
        const publicAppUrl = process.env.PUBLIC_APP_URL;
        if (!publicAppUrl) {
            throw new adapter_interface_1.PublishError('VALIDATION', `Instagram cannot fetch media from a relative URL ("${url}") without a ` +
                `public backend origin. Set PUBLIC_APP_URL in .env to an HTTPS URL ` +
                `(e.g. an ngrok tunnel) so Meta's servers can download the media.`);
        }
        try {
            const publicParsed = new URL(publicAppUrl);
            return `${publicParsed.protocol}//${publicParsed.host}${url}`;
        }
        catch (_a) {
            throw new adapter_interface_1.PublishError('VALIDATION', `Cannot parse PUBLIC_APP_URL ("${publicAppUrl}") — ensure it is a valid URL.`);
        }
    }
    if (!url.includes('localhost') && !url.includes('127.0.0.1')) {
        return url;
    }
    const publicAppUrl = process.env.PUBLIC_APP_URL;
    if (!publicAppUrl) {
        throw new adapter_interface_1.PublishError('VALIDATION', `Instagram cannot fetch image from localhost URL: ${url}. ` +
            `Set PUBLIC_APP_URL in .env to an HTTPS tunnel URL (e.g. ngrok) ` +
            `so Meta's servers can download the image.`);
    }
    try {
        const parsed = new URL(url);
        const publicParsed = new URL(publicAppUrl);
        const rewritten = `${publicParsed.protocol}//${publicParsed.host}${parsed.pathname}${parsed.search}`;
        return rewritten;
    }
    catch (_b) {
        throw new adapter_interface_1.PublishError('VALIDATION', `Cannot parse image URL: ${url}. Ensure it is a valid URL.`);
    }
}
async function fetchInstagramPermalink(mediaId, accessToken, username) {
    try {
        const resp = await fetch(`${IG_GRAPH_BASE}/${mediaId}?fields=permalink&access_token=${encodeURIComponent(accessToken)}`);
        if (resp.ok) {
            const data = (await resp.json());
            if (data.permalink)
                return data.permalink;
        }
    }
    catch (_a) {
    }
    const clean = username ? username.replace(/^@/, '') : '';
    return clean ? `https://www.instagram.com/${clean}/` : 'https://www.instagram.com/';
}
async function normalizeInstagramImage(sourceUrl, storage) {
    const IG_MIN_RATIO = 0.8;
    const IG_MAX_RATIO = 1.91;
    let buf;
    try {
        const resp = await fetch(sourceUrl, { redirect: 'follow' });
        if (!resp.ok) {
            throw new adapter_interface_1.PublishError('VALIDATION', `Failed to normalize image for Instagram: source image URL returned ` +
                `HTTP ${resp.status} ${resp.statusText} (${sourceUrl}). Meta's servers ` +
                `would hit the same error fetching image_url — fix the URL before publishing.`);
        }
        buf = Buffer.from(await resp.arrayBuffer());
    }
    catch (err) {
        if (err instanceof adapter_interface_1.PublishError)
            throw err;
        throw new adapter_interface_1.PublishError('VALIDATION', `Failed to normalize image for Instagram: could not fetch source image from ` +
            `${sourceUrl} — ${err.message}. Meta's servers would hit the ` +
            `same error — fix the URL before publishing.`);
    }
    let width = 0;
    let height = 0;
    try {
        const meta = await (0, sharp_1.default)(buf).metadata();
        width = meta.width || 0;
        height = meta.height || 0;
    }
    catch (err) {
        throw new adapter_interface_1.PublishError('VALIDATION', `Failed to normalize image for Instagram: sharp could not decode the image ` +
            `from ${sourceUrl} — ${err.message}. Ensure the file is a valid ` +
            `JPEG, PNG, WebP, or GIF image.`);
    }
    if (!width || !height) {
        throw new adapter_interface_1.PublishError('VALIDATION', `Failed to normalize image for Instagram: sharp decoded the image from ` +
            `${sourceUrl} but returned no width/height. The file may be corrupt or an ` +
            `unsupported format.`);
    }
    const ratio = width / height;
    if (ratio >= IG_MIN_RATIO && ratio <= IG_MAX_RATIO) {
        return null;
    }
    let targetW;
    let targetH;
    if (ratio > IG_MAX_RATIO) {
        targetW = width;
        targetH = Math.round(width / IG_MAX_RATIO);
    }
    else {
        targetW = Math.round(height * IG_MIN_RATIO);
        targetH = height;
    }
    let padded;
    try {
        padded = await (0, sharp_1.default)(buf)
            .resize({
            width: targetW,
            height: targetH,
            fit: 'contain',
            background: { r: 24, g: 24, b: 27, alpha: 1 },
        })
            .jpeg({ quality: 90, mozjpeg: true })
            .toBuffer();
    }
    catch (err) {
        throw new adapter_interface_1.PublishError('VALIDATION', `Failed to normalize image for Instagram: sharp could not pad the image ` +
            `(${width}x${height}, ratio ${ratio.toFixed(3)}:1) onto a ${targetW}x${targetH} ` +
            `canvas — ${err.message}.`);
    }
    let storedUrl;
    try {
        const stored = await storage.uploadBuffer(padded, 'image/jpeg', '.jpg');
        storedUrl = stored.url;
    }
    catch (err) {
        throw new adapter_interface_1.PublishError('VALIDATION', `Failed to normalize image for Instagram: the padded image was produced ` +
            `but could not be re-uploaded to storage — ${err.message}. ` +
            `Check STORAGE_PROVIDER config + bucket credentials.`);
    }
    return (0, uploads_dir_1.ensurePublicMediaUrl)(storedUrl);
}
async function readVideoDimensions(sourceUrl, logger) {
    try {
        const resp = await fetch(sourceUrl, { redirect: 'follow' });
        if (resp.ok) {
            const buf = Buffer.from(await resp.arrayBuffer());
            const meta = await (0, sharp_1.default)(buf).metadata();
            if (meta.width && meta.height) {
                return { width: meta.width, height: meta.height };
            }
        }
    }
    catch (err) {
        logger.debug(`sharp could not read IG video metadata for ${sourceUrl}: ${err.message} — falling back to ffprobe.`);
    }
    const localPath = (0, uploads_dir_1.resolveLocalUploadPath)(sourceUrl);
    const probeTarget = localPath !== null && localPath !== void 0 ? localPath : sourceUrl;
    try {
        const { execFile } = require('child_process');
        const stdout = await new Promise((resolve, reject) => {
            execFile('ffprobe', [
                '-v',
                'error',
                '-select_streams',
                'v:0',
                '-show_entries',
                'stream=width,height',
                '-of',
                'csv=p=0',
                probeTarget,
            ], { timeout: 15000 }, (error, out) => {
                if (error)
                    reject(error);
                else
                    resolve(out.trim());
            });
        });
        const parts = stdout.split(',').map((p) => parseInt(p.trim(), 10));
        if (parts.length >= 2 &&
            parts[0] &&
            parts[1] &&
            !Number.isNaN(parts[0]) &&
            !Number.isNaN(parts[1])) {
            return { width: parts[0], height: parts[1] };
        }
    }
    catch (err) {
        logger.warn(`Could not read IG REELS video dimensions via ffprobe for ${sourceUrl}: ${err.message}. ` +
            `Sending the video as-is — Meta may reject it if it falls outside the ` +
            `reel spec (aspect ratio 0.01:1–10:1, max 1920px wide).`);
    }
    return null;
}
//# sourceMappingURL=instagram.adapter.js.map