"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ThreadsAdapter = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const adapter_interface_1 = require("../adapter.interface");
const uploads_dir_1 = require("../../services/uploads-dir");
const THREADS_AUTHORIZE_URL = 'https://threads.net/oauth/authorize';
const THREADS_TOKEN_URL = 'https://graph.threads.net/oauth/access_token';
const THREADS_TOKEN_EXCHANGE_URL = 'https://graph.threads.net/oauth/access_token';
const THREADS_REFRESH_URL = 'https://graph.threads.net/refresh_access_token';
const THREADS_GRAPH_BASE = 'https://graph.threads.net/v1.0';
const THREADS_PROFILE_URL = `${THREADS_GRAPH_BASE}/me`;
const THREADS_SCOPES = ['threads_basic', 'threads_content_publish'];
const THREADS_TEXT_LIMIT = 500;
let ThreadsAdapter = class ThreadsAdapter {
    constructor() {
        this.platform = 'THREADS';
        this.name = 'Threads';
        this.toolTip = 'Connect your Threads account (Meta OAuth)';
        this.kind = 'OAUTH';
    }
    configured() {
        return Boolean(process.env.THREADS_APP_ID && process.env.THREADS_APP_SECRET);
    }
    getAuthUrl(_pkce, state, redirectUri) {
        const appId = process.env.THREADS_APP_ID;
        if (!appId) {
            throw new Error('Threads adapter not configured (missing THREADS_APP_ID). ' +
                'Add THREADS_APP_ID + THREADS_APP_SECRET to .env. ' +
                'Use the App ID from your Meta dashboard with the Threads product enabled.');
        }
        if (!redirectUri.startsWith('https://')) {
            throw new Error(`Threads OAuth requires an HTTPS redirect URI. Got: ${redirectUri}. ` +
                `Set PUBLIC_APP_URL to an HTTPS URL (e.g. https://your-tunnel.ngrok-free.app) ` +
                `and restart the backend.`);
        }
        const params = new URLSearchParams({
            client_id: appId,
            redirect_uri: redirectUri,
            state,
            scope: THREADS_SCOPES.join(' '),
            response_type: 'code',
        });
        return `${THREADS_AUTHORIZE_URL}?${params.toString()}`;
    }
    async exchangeCode(code, _pkce, redirectUri) {
        const appId = process.env.THREADS_APP_ID;
        const appSecret = process.env.THREADS_APP_SECRET;
        if (!appId || !appSecret) {
            throw new adapter_interface_1.PublishError('AUTH', 'Threads adapter not configured (missing THREADS_APP_ID or THREADS_APP_SECRET)');
        }
        const tokenResp = await fetch(THREADS_TOKEN_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                client_id: appId,
                client_secret: appSecret,
                grant_type: 'authorization_code',
                redirect_uri: redirectUri,
                code,
            }).toString(),
        });
        if (!tokenResp.ok) {
            const text = await tokenResp.text();
            throw new adapter_interface_1.PublishError('AUTH', `Threads code exchange failed (${tokenResp.status}): ${text}`);
        }
        const tokenData = (await tokenResp.json());
        if (!tokenData.access_token) {
            throw new adapter_interface_1.PublishError('AUTH', 'Threads returned no access_token');
        }
        if (!tokenData.user_id) {
            throw new adapter_interface_1.PublishError('AUTH', 'Threads returned no user_id — the OAuth endpoint may be misconfigured. ' +
                'Ensure the Threads product is enabled in your Meta App.');
        }
        const longLivedUrl = new URL(THREADS_TOKEN_EXCHANGE_URL);
        longLivedUrl.searchParams.set('grant_type', 'th_exchange_token');
        longLivedUrl.searchParams.set('client_secret', appSecret);
        longLivedUrl.searchParams.set('access_token', tokenData.access_token);
        const longLivedResp = await fetch(longLivedUrl.toString()).catch(() => null);
        if (longLivedResp && longLivedResp.ok) {
            const longLived = (await longLivedResp.json());
            if (longLived.access_token) {
                return Object.assign({ accessToken: longLived.access_token, expiresAt: longLived.expires_in
                        ? Math.floor(Date.now() / 1000) + longLived.expires_in
                        : Math.floor(Date.now() / 1000) + 60 * 24 * 3600, scopes: THREADS_SCOPES }, (tokenData.user_id
                    ? { threadsUserId: tokenData.user_id }
                    : {}));
            }
        }
        return Object.assign({ accessToken: tokenData.access_token, expiresAt: tokenData.expires_in
                ? Math.floor(Date.now() / 1000) + tokenData.expires_in
                : Math.floor(Date.now() / 1000) + 3600, scopes: THREADS_SCOPES }, (tokenData.user_id
            ? { threadsUserId: tokenData.user_id }
            : {}));
    }
    async getIdentity(tokens) {
        const fields = 'id,username';
        const profileResp = await fetch(`${THREADS_PROFILE_URL}?fields=${fields}&access_token=${encodeURIComponent(tokens.accessToken)}`);
        if (profileResp.status === 401) {
            throw new adapter_interface_1.PublishError('AUTH', 'Threads access token invalid or expired');
        }
        if (!profileResp.ok) {
            const text = await profileResp.text();
            throw new adapter_interface_1.PublishError('NETWORK', `Threads /me failed (${profileResp.status}): ${text}`);
        }
        const profile = (await profileResp.json());
        if (!profile.id) {
            throw new adapter_interface_1.PublishError('NETWORK', 'Threads /me returned no id');
        }
        const username = profile.username
            ? `@${profile.username}`
            : `Threads account ${profile.id}`;
        return {
            id: profile.id,
            username,
        };
    }
    async refresh(tokens) {
        var _a;
        if (!tokens.accessToken) {
            throw new adapter_interface_1.PublishError('AUTH', 'Cannot refresh: no access token present');
        }
        const refreshUrl = new URL(THREADS_REFRESH_URL);
        refreshUrl.searchParams.set('grant_type', 'th_refresh_token');
        refreshUrl.searchParams.set('access_token', tokens.accessToken);
        const resp = await fetch(refreshUrl.toString());
        if (resp.status === 401) {
            throw new adapter_interface_1.PublishError('AUTH', 'Threads token expired past refresh window — user must reconnect');
        }
        if (!resp.ok) {
            const text = await resp.text();
            throw new adapter_interface_1.PublishError('NETWORK', `Threads token refresh failed (${resp.status}): ${text}`);
        }
        const data = (await resp.json());
        if (!data.access_token) {
            throw new adapter_interface_1.PublishError('NETWORK', 'Threads refresh returned no access_token');
        }
        const priorThreadsUserId = tokens.threadsUserId;
        return Object.assign({ accessToken: data.access_token, expiresAt: data.expires_in
                ? Math.floor(Date.now() / 1000) + data.expires_in
                : Math.floor(Date.now() / 1000) + 60 * 24 * 3600, scopes: (_a = tokens.scopes) !== null && _a !== void 0 ? _a : THREADS_SCOPES }, (priorThreadsUserId ? { threadsUserId: priorThreadsUserId } : {}));
    }
    async publish(credentials, formatted) {
        var _a, _b, _c;
        const creds = credentials;
        if (!creds.accessToken) {
            throw new adapter_interface_1.PublishError('AUTH', 'Threads access token missing — user must reconnect');
        }
        const threadsUserId = creds.threadsUserId ||
            creds.userId ||
            creds.memberId ||
            '';
        if (!threadsUserId) {
            throw new adapter_interface_1.PublishError('AUTH', 'Threads account ID missing from credentials — user must reconnect');
        }
        const tagsLine = formatted.hashtags && formatted.hashtags.length > 0
            ? `\n${formatted.hashtags.map((t) => `#${t}`).join(' ')}`
            : '';
        const urlLine = formatted.url ? `\n${formatted.url}` : '';
        const autoCaption = `${formatted.title}\n\n${formatted.body}${urlLine}${tagsLine}`;
        const optCaption = (_b = (_a = formatted.options) === null || _a === void 0 ? void 0 : _a.caption) === null || _b === void 0 ? void 0 : _b.trim();
        const rawCaption = optCaption || autoCaption;
        const caption = rawCaption.length > THREADS_TEXT_LIMIT
            ? rawCaption.slice(0, THREADS_TEXT_LIMIT - 1) + '…'
            : rawCaption;
        if (!caption.trim()) {
            throw new adapter_interface_1.PublishError('VALIDATION', 'Threads post text is empty — supply a title or body');
        }
        const rawImageUrl = (_c = formatted.options) === null || _c === void 0 ? void 0 : _c.imageUrl;
        const isImagePost = Boolean(rawImageUrl);
        const createBody = new URLSearchParams();
        createBody.set('access_token', creds.accessToken);
        if (isImagePost) {
            createBody.set('media_type', 'IMAGE');
            createBody.set('image_url', await (0, uploads_dir_1.ensurePublicMediaUrl)(rawImageUrl));
            createBody.set('text', caption);
        }
        else {
            createBody.set('media_type', 'TEXT');
            createBody.set('text', caption);
        }
        const createResp = await fetch(`${THREADS_GRAPH_BASE}/${threadsUserId}/threads`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: createBody.toString(),
        });
        if (createResp.status === 401) {
            throw new adapter_interface_1.PublishError('AUTH', 'Threads access token expired — user must reconnect');
        }
        if (createResp.status === 403) {
            const text = await createResp.text();
            throw new adapter_interface_1.PublishError('AUTH', `Threads permission denied: ${text}. ` +
                `App may need threads_content_publish review or the Threads product ` +
                `is not enabled in the Meta App.`);
        }
        if (createResp.status === 429) {
            throw new adapter_interface_1.PublishError('RATE', 'Threads rate-limited — try again later (250 publishes / 24h per app)');
        }
        if (!createResp.ok) {
            const text = await createResp.text();
            throw new adapter_interface_1.PublishError('NETWORK', `Threads /threads create failed (${createResp.status}): ${text}`);
        }
        const createData = (await createResp.json());
        if (createData.error) {
            throw new adapter_interface_1.PublishError('VALIDATION', `Threads rejected container: ${createData.error.message}`);
        }
        if (!createData.id) {
            throw new adapter_interface_1.PublishError('NETWORK', 'Threads returned no container id');
        }
        const containerId = createData.id;
        const publishBody = new URLSearchParams({
            creation_id: containerId,
            access_token: creds.accessToken,
        });
        const publishResp = await fetch(`${THREADS_GRAPH_BASE}/${threadsUserId}/threads_publish`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: publishBody.toString(),
        });
        if (publishResp.status === 401) {
            throw new adapter_interface_1.PublishError('AUTH', 'Threads access token expired during publish');
        }
        if (publishResp.status === 429) {
            throw new adapter_interface_1.PublishError('RATE', 'Threads rate-limited during publish — try again later');
        }
        if (!publishResp.ok) {
            const text = await publishResp.text();
            throw new adapter_interface_1.PublishError('NETWORK', `Threads /threads_publish failed (${publishResp.status}): ${text}`);
        }
        const publishData = (await publishResp.json());
        if (publishData.error) {
            throw new adapter_interface_1.PublishError('VALIDATION', `Threads publish rejected: ${publishData.error.message}`);
        }
        if (!publishData.id) {
            throw new adapter_interface_1.PublishError('NETWORK', 'Threads returned no post id');
        }
        return {
            id: publishData.id,
            url: `https://www.threads.net/`,
        };
    }
};
exports.ThreadsAdapter = ThreadsAdapter;
exports.ThreadsAdapter = ThreadsAdapter = tslib_1.__decorate([
    (0, common_1.Injectable)()
], ThreadsAdapter);
//# sourceMappingURL=threads.adapter.js.map