"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.FacebookAdapter = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const adapter_interface_1 = require("../adapter.interface");
const uploads_dir_1 = require("../../services/uploads-dir");
const FB_AUTHORIZE_URL = 'https://www.facebook.com/v21.0/dialog/oauth';
const FB_TOKEN_URL = 'https://graph.facebook.com/v21.0/oauth/access_token';
const FB_GRAPH_BASE = 'https://graph.facebook.com/v21.0';
const FB_SCOPES = [
    'pages_show_list',
    'pages_read_engagement',
    'pages_manage_posts',
    'business_management',
];
let FacebookAdapter = class FacebookAdapter {
    constructor() {
        this.platform = 'FACEBOOK';
        this.name = 'Facebook';
        this.toolTip = 'Connect your Facebook Page (OAuth via Meta)';
        this.kind = 'OAUTH';
    }
    configured() {
        return Boolean(process.env.FACEBOOK_APP_ID && process.env.FACEBOOK_APP_SECRET);
    }
    getAuthUrl(_pkce, state, redirectUri) {
        if (!this.configured()) {
            throw new Error('Facebook adapter not configured (missing FACEBOOK_APP_ID/SECRET)');
        }
        const params = new URLSearchParams({
            client_id: process.env.FACEBOOK_APP_ID,
            redirect_uri: redirectUri,
            state,
            scope: FB_SCOPES.join(','),
            response_type: 'code',
            auth_type: 'rerequest',
        });
        return `${FB_AUTHORIZE_URL}?${params.toString()}`;
    }
    async exchangeCode(code, _pkce, redirectUri) {
        if (!this.configured()) {
            throw new Error('Facebook adapter not configured');
        }
        const shortLivedUrl = new URL(`${FB_TOKEN_URL}`);
        shortLivedUrl.searchParams.set('client_id', process.env.FACEBOOK_APP_ID);
        shortLivedUrl.searchParams.set('client_secret', process.env.FACEBOOK_APP_SECRET);
        shortLivedUrl.searchParams.set('redirect_uri', redirectUri);
        shortLivedUrl.searchParams.set('code', code);
        const shortResp = await fetch(shortLivedUrl.toString(), { method: 'GET' });
        if (!shortResp.ok) {
            const text = await shortResp.text();
            throw new adapter_interface_1.PublishError('AUTH', `Facebook code exchange failed (${shortResp.status}): ${text}`);
        }
        const shortData = (await shortResp.json());
        if (!shortData.access_token) {
            throw new adapter_interface_1.PublishError('AUTH', 'Facebook returned no access_token');
        }
        const longLivedUrl = new URL(`${FB_TOKEN_URL}`);
        longLivedUrl.searchParams.set('grant_type', 'fb_exchange_token');
        longLivedUrl.searchParams.set('client_id', process.env.FACEBOOK_APP_ID);
        longLivedUrl.searchParams.set('client_secret', process.env.FACEBOOK_APP_SECRET);
        longLivedUrl.searchParams.set('fb_exchange_token', shortData.access_token);
        const longResp = await fetch(longLivedUrl.toString(), { method: 'GET' });
        if (!longResp.ok) {
            return {
                accessToken: shortData.access_token,
                expiresAt: shortData.expires_in
                    ? Math.floor(Date.now() / 1000) + shortData.expires_in
                    : undefined,
                scopes: FB_SCOPES,
            };
        }
        const longData = (await longResp.json());
        return {
            accessToken: longData.access_token || shortData.access_token,
            expiresAt: longData.expires_in
                ? Math.floor(Date.now() / 1000) + longData.expires_in
                : Math.floor(Date.now() / 1000) + 60 * 24 * 3600,
            scopes: FB_SCOPES,
        };
    }
    async getIdentity(tokens) {
        const meResp = await fetch(`${FB_GRAPH_BASE}/me?fields=id,name&access_token=${encodeURIComponent(tokens.accessToken)}`);
        if (meResp.status === 401) {
            throw new adapter_interface_1.PublishError('AUTH', 'Facebook access token invalid or expired');
        }
        if (!meResp.ok) {
            const text = await meResp.text();
            throw new adapter_interface_1.PublishError('NETWORK', `Facebook /me failed (${meResp.status}): ${text}`);
        }
        const me = (await meResp.json());
        const pagesResp = await fetch(`${FB_GRAPH_BASE}/${me.id}/accounts?fields=id,name,access_token&access_token=${encodeURIComponent(tokens.accessToken)}`);
        if (!pagesResp.ok) {
            return {
                id: me.id,
                username: me.name,
            };
        }
        const pagesData = (await pagesResp.json());
        if (!pagesData.data || pagesData.data.length === 0) {
            return {
                id: me.id,
                username: me.name,
            };
        }
        const page = pagesData.data[0];
        return {
            id: me.id,
            username: `${me.name} (${page.name})`,
        };
    }
    async publish(credentials, formatted) {
        var _a, _b, _c, _d, _e, _f, _g;
        const creds = credentials;
        if (!creds.accessToken || !creds.userId) {
            throw new adapter_interface_1.PublishError('AUTH', 'Facebook credentials missing accessToken/userId');
        }
        const pagesResp = await fetch(`${FB_GRAPH_BASE}/${creds.userId}/accounts?fields=id,name,access_token&access_token=${encodeURIComponent(creds.accessToken)}`);
        if (pagesResp.status === 401) {
            throw new adapter_interface_1.PublishError('AUTH', 'Facebook user token expired — user must reconnect');
        }
        if (!pagesResp.ok) {
            const text = await pagesResp.text();
            throw new adapter_interface_1.PublishError('NETWORK', `Facebook /accounts failed (${pagesResp.status}): ${text}`);
        }
        const pagesData = (await pagesResp.json());
        if (!pagesData.data || pagesData.data.length === 0) {
            throw new adapter_interface_1.PublishError('VALIDATION', 'No Facebook Pages found. Create a Page at https://www.facebook.com/pages/create and reconnect.');
        }
        const page = creds.pageId
            ? pagesData.data.find((p) => p.id === creds.pageId) || pagesData.data[0]
            : pagesData.data[0];
        const optHashtags = (_b = (_a = formatted.options) === null || _a === void 0 ? void 0 : _a.hashtags) === null || _b === void 0 ? void 0 : _b.trim();
        const hashtagArr = optHashtags
            ? optHashtags.split(',').map((t) => t.trim()).filter(Boolean).slice(0, 10)
            : ((_c = formatted.hashtags) !== null && _c !== void 0 ? _c : []);
        const tagsLine = hashtagArr.length > 0
            ? `\n${hashtagArr.map((t) => `#${t}`).join(' ')}`
            : '';
        const urlLine = formatted.url ? `\n${formatted.url}` : '';
        const message = `${formatted.title}\n\n${formatted.body}${urlLine}${tagsLine}`;
        const imageUrl = (_d = formatted.options) === null || _d === void 0 ? void 0 : _d.imageUrl;
        let resp;
        if (imageUrl) {
            let mediaBuffer;
            let mediaContentType;
            const isVideo = (0, uploads_dir_1.isVideoMedia)(imageUrl);
            const localBytes = (0, uploads_dir_1.readLocalUploadFile)(imageUrl);
            if (localBytes) {
                mediaBuffer = localBytes;
                const ext = (_g = (_f = (_e = imageUrl.split(/[?#]/)[0].match(/\.[a-z0-9]+$/i)) === null || _e === void 0 ? void 0 : _e[0]) === null || _f === void 0 ? void 0 : _f.toLowerCase()) !== null && _g !== void 0 ? _g : '';
                const EXT_MIME = {
                    '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
                    '.gif': 'image/gif', '.webp': 'image/webp',
                    '.mp4': 'video/mp4',
                };
                mediaContentType = EXT_MIME[ext] || (isVideo ? 'video/mp4' : 'image/jpeg');
            }
            else {
                const absoluteUrl = (0, uploads_dir_1.resolvePublicMediaUrl)(imageUrl);
                if (!absoluteUrl) {
                    throw new adapter_interface_1.PublishError('VALIDATION', `Facebook media URL "${imageUrl}" is relative and PUBLIC_APP_URL is not set.`);
                }
                const dlResp = await fetch(absoluteUrl);
                if (!dlResp.ok) {
                    throw new adapter_interface_1.PublishError('NETWORK', `Failed to download media (${dlResp.status})`);
                }
                mediaBuffer = Buffer.from(await dlResp.arrayBuffer());
                mediaContentType = dlResp.headers.get('content-type') || (isVideo ? 'video/mp4' : 'image/jpeg');
            }
            const endpoint = isVideo ? 'videos' : 'photos';
            const textField = isVideo ? 'description' : 'caption';
            const uploadUrl = `${FB_GRAPH_BASE}/${page.id}/${endpoint}`;
            const boundary = `----NetAmplify${Date.now()}`;
            const formDataParts = [];
            formDataParts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${textField}"\r\n\r\n${message}\r\n`));
            formDataParts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="access_token"\r\n\r\n${page.access_token}\r\n`));
            const filename = isVideo ? 'upload.mp4' : `upload.${mediaContentType.split('/')[1] || 'jpg'}`;
            formDataParts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="source"; filename="${filename}"\r\nContent-Type: ${mediaContentType}\r\n\r\n`));
            formDataParts.push(Buffer.from(mediaBuffer));
            formDataParts.push(Buffer.from(`\r\n--${boundary}--\r\n`));
            const body = Buffer.concat(formDataParts);
            resp = await fetch(uploadUrl, {
                method: 'POST',
                headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
                body,
            });
        }
        else {
            const feedUrl = `${FB_GRAPH_BASE}/${page.id}/feed`;
            const postBody = new URLSearchParams({
                message,
                access_token: page.access_token,
            });
            resp = await fetch(feedUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: postBody.toString(),
            });
        }
        if (resp.status === 401) {
            throw new adapter_interface_1.PublishError('AUTH', 'Facebook page token invalid — user must reconnect');
        }
        if (resp.status === 403) {
            const text = await resp.text();
            if (text.includes('permission')) {
                throw new adapter_interface_1.PublishError('AUTH', `Facebook permission denied: ${text}. App may need pages_manage_posts review.`);
            }
            throw new adapter_interface_1.PublishError('AUTH', `Facebook forbidden: ${text}`);
        }
        if (resp.status === 429) {
            throw new adapter_interface_1.PublishError('RATE', 'Facebook rate-limited — try again later');
        }
        if (!resp.ok) {
            const text = await resp.text();
            if (resp.status >= 400 && resp.status < 500 && resp.status !== 429) {
                throw new adapter_interface_1.PublishError('VALIDATION', `Facebook rejected post (${resp.status}): ${text.slice(0, 300)}`);
            }
            throw new adapter_interface_1.PublishError('NETWORK', `Facebook publish failed (${resp.status}): ${text}`);
        }
        const data = (await resp.json());
        if (data.error) {
            throw new adapter_interface_1.PublishError('VALIDATION', `Facebook rejected post: ${data.error.message}`);
        }
        if (!data.id) {
            throw new adapter_interface_1.PublishError('NETWORK', 'Facebook returned no post id');
        }
        const postId = data.id.split('_')[0] || data.id;
        return {
            id: postId,
            url: `https://www.facebook.com/${page.id}/posts/${postId}`,
        };
    }
};
exports.FacebookAdapter = FacebookAdapter;
exports.FacebookAdapter = FacebookAdapter = tslib_1.__decorate([
    (0, common_1.Injectable)()
], FacebookAdapter);
//# sourceMappingURL=facebook.adapter.js.map