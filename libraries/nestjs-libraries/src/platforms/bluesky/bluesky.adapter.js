"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.BlueskyAdapter = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const adapter_interface_1 = require("../adapter.interface");
const uploads_dir_1 = require("../../services/uploads-dir");
const BLUESKY_PDS_BASE = 'https://bsky.social/xrpc';
const BLUESKY_PUBLIC_BASE = 'https://public.api.bsky.app/xrpc';
const BLUESKY_VIDEO_BASE = 'https://video.bsky.app/xrpc';
const MAX_IMAGE_BYTES = 1000000;
const BLUESKY_IMAGE_MIMES = new Set([
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
]);
const EXT_TO_MIME = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.mp4': 'video/mp4',
};
function decodeJwtExp(jwt) {
    try {
        const parts = jwt.split('.');
        if (parts.length < 2)
            return null;
        const payloadB64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
        const padded = payloadB64.padEnd(payloadB64.length + ((4 - (payloadB64.length % 4)) % 4), '=');
        const payload = JSON.parse(Buffer.from(padded, 'base64').toString('utf8'));
        return typeof payload.exp === 'number' ? payload.exp : null;
    }
    catch (_a) {
        return null;
    }
}
function decodeJwtAud(jwt) {
    try {
        const parts = jwt.split('.');
        if (parts.length < 2)
            return null;
        const payloadB64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
        const padded = payloadB64.padEnd(payloadB64.length + ((4 - (payloadB64.length % 4)) % 4), '=');
        const payload = JSON.parse(Buffer.from(padded, 'base64').toString('utf8'));
        return typeof payload.aud === 'string' ? payload.aud : null;
    }
    catch (_a) {
        return null;
    }
}
async function resolvePdsUrl(pdsDid) {
    var _a, _b, _c;
    if (pdsDid.startsWith('did:web:')) {
        return `https://${pdsDid.slice('did:web:'.length)}`;
    }
    if (pdsDid.startsWith('did:plc:')) {
        try {
            const resp = await fetch(`https://plc.directory/${pdsDid}`);
            if (!resp.ok)
                return null;
            const data = (await resp.json());
            return (_c = (_b = (_a = data.service) === null || _a === void 0 ? void 0 : _a[0]) === null || _b === void 0 ? void 0 : _b.serviceEndpoint) !== null && _c !== void 0 ? _c : null;
        }
        catch (_d) {
            return null;
        }
    }
    return null;
}
let BlueskyAdapter = class BlueskyAdapter {
    constructor() {
        this.platform = 'BLUESKY';
        this.name = 'Bluesky';
        this.toolTip = 'Paste your handle + App Password';
        this.kind = 'SIMPLE';
    }
    configured() {
        return true;
    }
    async validateCredentials(input) {
        const handle = input.handle;
        const appPassword = input.appPassword;
        if (!handle || typeof handle !== 'string') {
            throw new adapter_interface_1.PublishError('VALIDATION', 'handle is required');
        }
        if (!appPassword || typeof appPassword !== 'string') {
            throw new adapter_interface_1.PublishError('VALIDATION', 'appPassword is required');
        }
        const resp = await fetch(`${BLUESKY_PDS_BASE}/com.atproto.server.createSession`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ identifier: handle, password: appPassword }),
        });
        if (resp.status === 401) {
            throw new adapter_interface_1.PublishError('AUTH', 'Bluesky rejected these credentials — create the app password in Settings → App passwords');
        }
        if (resp.status === 429) {
            throw new adapter_interface_1.PublishError('RATE', 'Bluesky rate-limited — try again later');
        }
        if (!resp.ok) {
            const text = await resp.text();
            throw new adapter_interface_1.PublishError('NETWORK', `Bluesky createSession failed (${resp.status}): ${text}`);
        }
        const data = (await resp.json());
        if (data.error) {
            throw new adapter_interface_1.PublishError('AUTH', `Bluesky rejected: ${data.message || data.error}`);
        }
        return {
            identity: {
                id: data.did,
                username: data.handle,
            },
            credentials: {
                accessJwt: data.accessJwt,
                refreshJwt: data.refreshJwt,
                did: data.did,
                handle: data.handle,
            },
        };
    }
    async refreshCredentials(credentials) {
        var _a, _b;
        const creds = credentials;
        if (!creds.accessJwt || !creds.refreshJwt) {
            throw new adapter_interface_1.PublishError('AUTH', 'Cannot refresh Bluesky session: missing accessJwt or refreshJwt');
        }
        const exp = decodeJwtExp(creds.accessJwt);
        const nowSec = Math.floor(Date.now() / 1000);
        if (exp !== null && exp - nowSec > 300) {
            return credentials;
        }
        const resp = await fetch(`${BLUESKY_PDS_BASE}/com.atproto.server.refreshSession`, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${creds.refreshJwt}`,
                'Content-Type': 'application/json',
            },
        });
        if (resp.status === 401) {
            throw new adapter_interface_1.PublishError('AUTH', 'Bluesky refresh token invalid or revoked — user must reconnect');
        }
        if (resp.status === 429) {
            throw new adapter_interface_1.PublishError('RATE', 'Bluesky rate-limited during refresh — try again later');
        }
        if (!resp.ok) {
            const text = await resp.text();
            throw new adapter_interface_1.PublishError('NETWORK', `Bluesky refreshSession failed (${resp.status}): ${text}`);
        }
        const data = (await resp.json());
        if (!data.accessJwt || !data.refreshJwt) {
            throw new adapter_interface_1.PublishError('NETWORK', 'Bluesky refreshSession returned no accessJwt/refreshJwt');
        }
        return Object.assign(Object.assign({}, creds), { accessJwt: data.accessJwt, refreshJwt: data.refreshJwt, did: (_a = data.did) !== null && _a !== void 0 ? _a : creds.did, handle: (_b = data.handle) !== null && _b !== void 0 ? _b : creds.handle });
    }
    async publish(credentials, formatted) {
        var _a, _b, _c;
        const creds = credentials;
        if (!creds.accessJwt || !creds.did) {
            throw new adapter_interface_1.PublishError('AUTH', 'Bluesky access token or DID missing from credentials');
        }
        const text = formatted.body;
        const graphemeCount = countGraphemes(text);
        if (graphemeCount > 300) {
            throw new adapter_interface_1.PublishError('VALIDATION', `Bluesky post exceeds 300 graphemes (got ${graphemeCount}) — ` +
                `the format-engine should have truncated to 300. Check the blueskyFormatter.`);
        }
        const facets = [];
        if (formatted.url) {
            const urlStart = text.indexOf(formatted.url);
            if (urlStart >= 0) {
                const urlEnd = urlStart + formatted.url.length;
                const byteStart = utf16ToUtf8ByteOffset(text, urlStart);
                const byteEnd = utf16ToUtf8ByteOffset(text, urlEnd);
                facets.push({
                    $type: 'app.bsky.richtext.facet',
                    index: { byteStart, byteEnd },
                    features: [
                        {
                            $type: 'app.bsky.richtext.facet#link',
                            uri: formatted.url,
                        },
                    ],
                });
            }
        }
        const mediaUrl = (_a = formatted.options) === null || _a === void 0 ? void 0 : _a.imageUrl;
        let embed;
        if (mediaUrl) {
            if ((0, uploads_dir_1.isVideoMedia)(mediaUrl)) {
                embed = await this.uploadVideoEmbed(mediaUrl, creds.accessJwt, creds.did);
            }
            else {
                const altText = (_c = (_b = formatted.options) === null || _b === void 0 ? void 0 : _b.altText) !== null && _c !== void 0 ? _c : '';
                embed = await this.uploadImageEmbed(mediaUrl, creds.accessJwt, altText);
            }
        }
        const createRecordBody = {
            repo: creds.did,
            collection: 'app.bsky.feed.post',
            record: Object.assign(Object.assign({ $type: 'app.bsky.feed.post', text, createdAt: new Date().toISOString() }, (facets.length > 0 ? { facets } : {})), (embed ? { embed } : {})),
        };
        const resp = await fetch(`${BLUESKY_PDS_BASE}/com.atproto.repo.createRecord`, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${creds.accessJwt}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(createRecordBody),
        });
        if (resp.status === 401) {
            throw new adapter_interface_1.PublishError('AUTH', 'Bluesky access token invalid — user must reconnect');
        }
        if (resp.status === 429) {
            throw new adapter_interface_1.PublishError('RATE', 'Bluesky rate-limited — try again later');
        }
        if (!resp.ok) {
            const text = await resp.text();
            if (resp.status === 400 && text.includes('ExpiredToken')) {
                throw new adapter_interface_1.PublishError('AUTH', 'Bluesky access token expired (refresh did not cover this request) — user must reconnect');
            }
            throw new adapter_interface_1.PublishError('NETWORK', `Bluesky publish failed (${resp.status}): ${text}`);
        }
        const data = (await resp.json());
        if (!data.uri) {
            throw new adapter_interface_1.PublishError('NETWORK', 'Bluesky returned no post URI');
        }
        const rkey = data.uri.split('/').pop();
        const url = `https://bsky.app/profile/${creds.handle}/post/${rkey}`;
        return {
            id: rkey !== null && rkey !== void 0 ? rkey : data.uri,
            url,
        };
    }
    async readMediaBytes(mediaUrl) {
        var _a, _b, _c, _d, _e, _f, _g;
        const localBytes = (0, uploads_dir_1.readLocalUploadFile)(mediaUrl);
        if (localBytes) {
            const ext = (_c = (_b = (_a = mediaUrl.split(/[?#]/)[0].match(/\.[a-z0-9]+$/i)) === null || _a === void 0 ? void 0 : _a[0]) === null || _b === void 0 ? void 0 : _b.toLowerCase()) !== null && _c !== void 0 ? _c : '';
            const mimeType = EXT_TO_MIME[ext];
            if (!mimeType) {
                throw new adapter_interface_1.PublishError('VALIDATION', `Bluesky media has an unsupported extension ("${ext}"). Supported: jpg, png, gif, webp, mp4.`);
            }
            return { bytes: localBytes, mimeType };
        }
        const resp = await fetch(mediaUrl, {
            headers: { 'ngrok-skip-browser-warning': 'true' },
        });
        if (!resp.ok) {
            throw new adapter_interface_1.PublishError('NETWORK', `Could not fetch media for Bluesky upload (${resp.status}): ${mediaUrl}`);
        }
        const bytes = Buffer.from(await resp.arrayBuffer());
        const contentType = (_d = resp.headers.get('content-type')) !== null && _d !== void 0 ? _d : '';
        const mimeType = contentType.split(';')[0].trim() || EXT_TO_MIME[(_g = (_f = (_e = mediaUrl.split(/[?#]/)[0].match(/\.[a-z0-9]+$/i)) === null || _e === void 0 ? void 0 : _e[0]) === null || _f === void 0 ? void 0 : _f.toLowerCase()) !== null && _g !== void 0 ? _g : ''] || '';
        if (!mimeType) {
            throw new adapter_interface_1.PublishError('VALIDATION', `Could not determine the media type for Bluesky upload: ${mediaUrl}`);
        }
        return { bytes, mimeType };
    }
    async uploadImageEmbed(mediaUrl, accessToken, altText) {
        let { bytes, mimeType } = await this.readMediaBytes(mediaUrl);
        if (!BLUESKY_IMAGE_MIMES.has(mimeType)) {
            throw new adapter_interface_1.PublishError('VALIDATION', `Bluesky does not accept "${mimeType}" images. Accepted: jpeg, png, webp, gif. ` +
                `If this is a video, it should be published as a video embed.`);
        }
        if (bytes.length > MAX_IMAGE_BYTES) {
            try {
                const sharp = (await Promise.resolve().then(() => tslib_1.__importStar(require('sharp')))).default;
                const qualities = [85, 75, 65, 55];
                for (const q of qualities) {
                    const resized = await sharp(bytes)
                        .resize({ width: 2000, withoutEnlargement: true })
                        .jpeg({ quality: q })
                        .toBuffer();
                    if (resized.length <= 950000) {
                        bytes = resized;
                        mimeType = 'image/jpeg';
                        break;
                    }
                    if (q === qualities[qualities.length - 1]) {
                        bytes = resized;
                        mimeType = 'image/jpeg';
                    }
                }
            }
            catch (_a) {
                throw new adapter_interface_1.PublishError('VALIDATION', `Image is ${(bytes.length / 1024 / 1024).toFixed(1)}MB; Bluesky requires ≤1MB. ` +
                    `Resize the image (or install sharp: pnpm rebuild sharp) and try again.`);
            }
        }
        const uploadResp = await fetch(`${BLUESKY_PDS_BASE}/com.atproto.repo.uploadBlob`, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': mimeType,
            },
            body: bytes,
        });
        if (uploadResp.status === 401) {
            throw new adapter_interface_1.PublishError('AUTH', 'Bluesky access token invalid during image upload');
        }
        if (!uploadResp.ok) {
            const errText = await uploadResp.text();
            throw new adapter_interface_1.PublishError('NETWORK', `Bluesky image upload failed (${uploadResp.status}): ${errText.slice(0, 300)}`);
        }
        const uploadData = (await uploadResp.json());
        if (!uploadData.blob) {
            throw new adapter_interface_1.PublishError('NETWORK', 'Bluesky uploadBlob returned no blob reference');
        }
        return {
            $type: 'app.bsky.embed.images',
            images: [
                {
                    alt: altText,
                    image: uploadData.blob,
                },
            ],
        };
    }
    async uploadVideoEmbed(mediaUrl, accessToken, did) {
        var _a, _b, _c, _d, _e, _f, _g, _h, _j;
        const { bytes, mimeType } = await this.readMediaBytes(mediaUrl);
        if (mimeType !== 'video/mp4') {
            throw new adapter_interface_1.PublishError('VALIDATION', `Bluesky only accepts video/mp4 for video embeds (got "${mimeType}"). ` +
                `Re-encode with: ffmpeg -i input -c:v libx264 -c:a aac output.mp4`);
        }
        if (bytes.length > 50 * 1024 * 1024) {
            throw new adapter_interface_1.PublishError('VALIDATION', `Video is ${(bytes.length / 1024 / 1024).toFixed(1)}MB; Bluesky's limit is 50MB. ` +
                `Compress with: ffmpeg -i input -c:v libx264 -crf 28 -c:a aac output.mp4`);
        }
        const serviceJwt = await this.getServiceJwt(accessToken);
        const filename = mediaUrl.split(/[?#]/)[0].split('/').pop() || 'video.mp4';
        const uploadUrl = new URL(`${BLUESKY_VIDEO_BASE}/app.bsky.video.uploadVideo`);
        uploadUrl.searchParams.set('did', did);
        uploadUrl.searchParams.set('name', filename);
        const uploadResp = await fetch(uploadUrl.toString(), {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${serviceJwt}`,
                'Content-Type': 'video/mp4',
            },
            body: bytes,
        });
        if (uploadResp.status === 401) {
            const errBody = await uploadResp.text().catch(() => '<no body>');
            let errError = '';
            try {
                const parsed = JSON.parse(errBody);
                errError = (_c = (_b = (_a = parsed.jobStatus) === null || _a === void 0 ? void 0 : _a.error) !== null && _b !== void 0 ? _b : parsed.error) !== null && _c !== void 0 ? _c : '';
            }
            catch (_k) {
            }
            if (errError === 'unconfirmed_email') {
                throw new adapter_interface_1.PublishError('VALIDATION', 'Bluesky requires a CONFIRMED email address to upload videos. ' +
                    'Go to bsky.app → Settings → Email → click the confirmation link ' +
                    'in the verification email Bluesky sent you. Then retry the ' +
                    'publish. (Your Bluesky connection is fine — text and image posts ' +
                    'work without a confirmed email; only video uploads require it.)');
            }
            throw new adapter_interface_1.PublishError('NETWORK', `Bluesky video service rejected the upload (401). The accessJwt is valid ` +
                `(getServiceAuth succeeded) — the connection is NOT revoked. ` +
                `The video service may be transiently unavailable or the video may ` +
                `need re-encoding (H.264 mp4, ≤50MB). Response: ${errBody.slice(0, 200)}`);
        }
        let uploadData;
        if (uploadResp.status === 409) {
            const body409 = (await uploadResp.json().catch(() => ({})));
            if (body409.jobId) {
                uploadData = { jobId: body409.jobId };
            }
            else {
                throw new adapter_interface_1.PublishError('NETWORK', `Bluesky video service returned 409 (already_exists) but no jobId — ` +
                    `cannot retrieve the processed video. Response: ${JSON.stringify(body409).slice(0, 200)}`);
            }
        }
        else if (!uploadResp.ok) {
            const errText = await uploadResp.text();
            throw new adapter_interface_1.PublishError('NETWORK', `Bluesky video upload failed (${uploadResp.status}): ${errText.slice(0, 300)}`);
        }
        else {
            uploadData = (await uploadResp.json());
        }
        if (uploadData.blob) {
            return {
                $type: 'app.bsky.embed.video',
                video: uploadData.blob,
            };
        }
        if (!uploadData.jobId) {
            throw new adapter_interface_1.PublishError('NETWORK', 'Bluesky video service returned no jobId and no blob — upload may have failed');
        }
        const POLL_TIMEOUT_MS = 120000;
        const POLL_INTERVAL_MS = 3000;
        const deadline = Date.now() + POLL_TIMEOUT_MS;
        let videoBlob;
        while (Date.now() < deadline) {
            const statusUrl = new URL(`${BLUESKY_VIDEO_BASE}/app.bsky.video.getJobStatus`);
            statusUrl.searchParams.set('jobId', uploadData.jobId);
            const statusResp = await fetch(statusUrl.toString(), {
                headers: { Authorization: `Bearer ${accessToken}` },
            });
            if (!statusResp.ok) {
                await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
                continue;
            }
            const statusData = (await statusResp.json());
            const state = (_d = statusData.jobStatus) === null || _d === void 0 ? void 0 : _d.state;
            if (state === 'JOB_STATE_COMPLETED' && ((_e = statusData.jobStatus) === null || _e === void 0 ? void 0 : _e.blob)) {
                videoBlob = statusData.jobStatus.blob;
                break;
            }
            if (state === 'JOB_STATE_FAILED') {
                throw new adapter_interface_1.PublishError('VALIDATION', `Bluesky could not process the video: ${(_j = (_g = (_f = statusData.jobStatus) === null || _f === void 0 ? void 0 : _f.error) !== null && _g !== void 0 ? _g : (_h = statusData.jobStatus) === null || _h === void 0 ? void 0 : _h.message) !== null && _j !== void 0 ? _j : 'unknown error'}. ` +
                    `Ensure it's H.264 mp4, ≤50MB, ≤60s.`);
            }
            await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
        }
        if (!videoBlob) {
            throw new adapter_interface_1.PublishError('NETWORK', `Bluesky video processing timed out after ${POLL_TIMEOUT_MS / 1000}s (jobId: ${uploadData.jobId}). ` +
                `The video may still publish asynchronously — check bsky.app for the post.`);
        }
        return {
            $type: 'app.bsky.embed.video',
            video: videoBlob,
        };
    }
    async getServiceJwt(accessToken) {
        const pdsDid = decodeJwtAud(accessToken);
        if (!pdsDid) {
            throw new adapter_interface_1.PublishError('NETWORK', 'Could not extract the PDS DID from the Bluesky access token — ' +
                'the JWT payload has no `aud` claim. The user may need to reconnect.');
        }
        const pdsUrl = await resolvePdsUrl(pdsDid);
        if (!pdsUrl) {
            throw new adapter_interface_1.PublishError('NETWORK', `Could not resolve the PDS URL from DID "${pdsDid}". ` +
                `The user's PDS may be unreachable or the DID format is unsupported.`);
        }
        const authUrl = new URL(`${pdsUrl}/xrpc/com.atproto.server.getServiceAuth`);
        authUrl.searchParams.set('aud', pdsDid);
        authUrl.searchParams.set('lxm', 'com.atproto.repo.uploadBlob');
        authUrl.searchParams.set('exp', String(Math.floor(Date.now() / 1000) + 1800));
        const resp = await fetch(authUrl.toString(), {
            headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (resp.status === 401) {
            throw new adapter_interface_1.PublishError('AUTH', 'Bluesky access token expired — could not mint service JWT for video upload');
        }
        if (!resp.ok) {
            const errText = await resp.text();
            throw new adapter_interface_1.PublishError('NETWORK', `Bluesky getServiceAuth failed (${resp.status}) on PDS ${pdsUrl}: ${errText.slice(0, 300)}`);
        }
        const data = (await resp.json());
        if (!data.token) {
            throw new adapter_interface_1.PublishError('NETWORK', `Bluesky getServiceAuth on PDS ${pdsUrl} returned no token`);
        }
        return data.token;
    }
};
exports.BlueskyAdapter = BlueskyAdapter;
exports.BlueskyAdapter = BlueskyAdapter = tslib_1.__decorate([
    (0, common_1.Injectable)()
], BlueskyAdapter);
function countGraphemes(s) {
    if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
        const Ctor = Intl.Segmenter;
        const segmenter = new Ctor('en', { granularity: 'grapheme' });
        let count = 0;
        for (const _ of segmenter.segment(s)) {
            count++;
        }
        return count;
    }
    return [...s].length;
}
function utf16ToUtf8ByteOffset(s, utf16Offset) {
    const sub = s.slice(0, utf16Offset);
    return Buffer.from(sub, 'utf8').length;
}
//# sourceMappingURL=bluesky.adapter.js.map