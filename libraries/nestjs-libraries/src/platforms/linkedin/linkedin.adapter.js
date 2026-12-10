"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LinkedInAdapter = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const adapter_interface_1 = require("../adapter.interface");
const LINKEDIN_AUTHORIZE_URL = 'https://www.linkedin.com/oauth/v2/authorization';
const LINKEDIN_TOKEN_URL = 'https://www.linkedin.com/oauth/v2/accessToken';
const LINKEDIN_API_BASE = 'https://api.linkedin.com/v2';
const LINKEDIN_SCOPES = ['openid', 'profile', 'w_member_social'];
function basicAuthHeader(clientId, clientSecret) {
    return 'Basic ' + Buffer.from(`${clientId}:${clientSecret}`, 'utf8').toString('base64');
}
let LinkedInAdapter = class LinkedInAdapter {
    constructor() {
        this.platform = 'LINKEDIN';
        this.name = 'LinkedIn';
        this.toolTip = 'Connect with your LinkedIn account (OAuth)';
        this.kind = 'OAUTH';
    }
    configured() {
        return Boolean(process.env.LINKEDIN_CLIENT_ID && process.env.LINKEDIN_CLIENT_SECRET);
    }
    getAuthUrl(pkce, state, redirectUri) {
        if (!this.configured()) {
            throw new Error('LinkedIn adapter not configured (missing LINKEDIN_CLIENT_ID/SECRET)');
        }
        const params = new URLSearchParams({
            response_type: 'code',
            client_id: process.env.LINKEDIN_CLIENT_ID,
            redirect_uri: redirectUri,
            scope: LINKEDIN_SCOPES.join(' '),
            state,
            code_challenge: pkce.code_challenge,
            code_challenge_method: pkce.code_challenge_method,
        });
        return `${LINKEDIN_AUTHORIZE_URL}?${params.toString()}`;
    }
    async exchangeCode(code, pkce, redirectUri) {
        if (!this.configured()) {
            throw new Error('LinkedIn adapter not configured');
        }
        const body = new URLSearchParams({
            grant_type: 'authorization_code',
            code,
            redirect_uri: redirectUri,
            client_id: process.env.LINKEDIN_CLIENT_ID,
            client_secret: process.env.LINKEDIN_CLIENT_SECRET,
        });
        const resp = await fetch(LINKEDIN_TOKEN_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
            },
            body: body.toString(),
        });
        if (resp.status === 401 || resp.status === 400) {
            const text = await resp.text();
            throw new adapter_interface_1.PublishError('AUTH', `LinkedIn code exchange failed: ${text}`);
        }
        if (!resp.ok) {
            const text = await resp.text();
            throw new adapter_interface_1.PublishError('NETWORK', `LinkedIn token exchange failed (${resp.status}): ${text}`);
        }
        const data = (await resp.json());
        let memberId;
        if (data.id_token) {
            const parts = data.id_token.split('.');
            if (parts.length >= 2) {
                try {
                    const payload = JSON.parse(Buffer.from(parts[1], 'base64').toString('utf8'));
                    memberId = payload.sub;
                }
                catch (_a) {
                }
            }
        }
        return Object.assign({ accessToken: data.access_token, refreshToken: data.refresh_token, expiresAt: data.expires_in
                ? Math.floor(Date.now() / 1000) + data.expires_in
                : undefined, scopes: data.scope ? data.scope.split(' ') : LINKEDIN_SCOPES }, (memberId ? { memberId } : {}));
    }
    async getIdentity(tokens) {
        var _a, _b;
        const resp = await fetch(`${LINKEDIN_API_BASE}/userinfo`, {
            headers: { Authorization: `Bearer ${tokens.accessToken}` },
        });
        if (resp.status === 401) {
            throw new adapter_interface_1.PublishError('AUTH', 'LinkedIn access token invalid or expired');
        }
        if (!resp.ok) {
            const text = await resp.text();
            throw new adapter_interface_1.PublishError('NETWORK', `LinkedIn getIdentity failed (${resp.status}): ${text}`);
        }
        const data = (await resp.json());
        if (!data.sub) {
            throw new adapter_interface_1.PublishError('NETWORK', 'LinkedIn returned no sub (member id)');
        }
        return {
            id: data.sub,
            username: data.name || `${(_a = data.given_name) !== null && _a !== void 0 ? _a : ''} ${(_b = data.family_name) !== null && _b !== void 0 ? _b : ''}`.trim() || data.sub,
        };
    }
    async publish(credentials, formatted) {
        var _a, _b, _c;
        const creds = credentials;
        if (!creds.accessToken) {
            throw new adapter_interface_1.PublishError('AUTH', 'LinkedIn access token missing from credentials');
        }
        const authorUrn = creds.memberId ? `urn:li:person:${creds.memberId}` : undefined;
        if (!authorUrn) {
            throw new adapter_interface_1.PublishError('AUTH', 'LinkedIn memberId missing — user must reconnect to republish their identity');
        }
        const optHashtags = (_b = (_a = formatted.options) === null || _a === void 0 ? void 0 : _a.hashtags) === null || _b === void 0 ? void 0 : _b.trim();
        const hashtagArr = optHashtags
            ? optHashtags.split(',').map((t) => t.trim()).filter(Boolean).slice(0, 3)
            : ((_c = formatted.hashtags) !== null && _c !== void 0 ? _c : []).slice(0, 3);
        const tagsLine = hashtagArr.length > 0
            ? `\n\n${hashtagArr.map((t) => `#${t}`).join(' ')}`
            : '';
        const text = `${formatted.title}\n\n${formatted.body}${formatted.url ? `\n${formatted.url}` : ''}${tagsLine}`.trim();
        if (text.length > 3000) {
            throw new adapter_interface_1.PublishError('VALIDATION', `LinkedIn post exceeds 3000 chars (got ${text.length})`);
        }
        const payload = {
            author: authorUrn,
            lifecycleState: 'PUBLISHED',
            specificContent: {
                'com.linkedin.ugc.ShareContent': {
                    shareCommentary: { text },
                    shareMediaCategory: 'NONE',
                },
            },
            visibility: {
                'com.linkedin.ugc.MemberNetworkVisibility': 'PUBLIC',
            },
        };
        const resp = await fetch(`${LINKEDIN_API_BASE}/ugcPosts`, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${creds.accessToken}`,
                'Content-Type': 'application/json',
                'X-Restli-Protocol-Version': '2.0.0',
            },
            body: JSON.stringify(payload),
        });
        if (resp.status === 401) {
            throw new adapter_interface_1.PublishError('AUTH', 'LinkedIn access token invalid — user must reconnect');
        }
        if (resp.status === 403) {
            const text = await resp.text();
            if (text.toLowerCase().includes('scope') || text.toLowerCase().includes('permission')) {
                throw new adapter_interface_1.PublishError('AUTH', 'LinkedIn app not in "limited access" dev mode — add the user as a test user in LinkedIn developer console');
            }
            throw new adapter_interface_1.PublishError('AUTH', `LinkedIn forbidden: ${text}`);
        }
        if (resp.status === 429) {
            throw new adapter_interface_1.PublishError('RATE', 'LinkedIn rate-limited — try again later');
        }
        if (!resp.ok) {
            const text = await resp.text();
            throw new adapter_interface_1.PublishError('NETWORK', `LinkedIn publish failed (${resp.status}): ${text}`);
        }
        const data = (await resp.json());
        if (!data.id) {
            throw new adapter_interface_1.PublishError('NETWORK', 'LinkedIn returned no post id');
        }
        return {
            id: data.id,
            url: `https://www.linkedin.com/feed/update/${data.id}/`,
        };
    }
};
exports.LinkedInAdapter = LinkedInAdapter;
exports.LinkedInAdapter = LinkedInAdapter = tslib_1.__decorate([
    (0, common_1.Injectable)()
], LinkedInAdapter);
//# sourceMappingURL=linkedin.adapter.js.map