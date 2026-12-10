"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.OAuthController = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const jwt_1 = require("@nestjs/jwt");
const connections_service_1 = require("../../../../../libraries/nestjs-libraries/src/database/prisma/connections/connections.service");
const registry_1 = require("../../../../../libraries/nestjs-libraries/src/platforms/registry");
const adapter_interface_1 = require("../../../../../libraries/nestjs-libraries/src/platforms/adapter.interface");
const pkce_1 = require("../../../../../libraries/nestjs-libraries/src/platforms/oauth/pkce");
const error_mapper_1 = require("../../../../../libraries/nestjs-libraries/src/services/error.mapper");
const schemas_1 = require("../../../../../libraries/nestjs-libraries/src/validation/schemas");
const oauth_redirect_1 = require("./oauth-redirect");
const OAUTH_COOKIE_NAME = 'netamplify_oauth_state';
const OAUTH_COOKIE_TTL_MS = 10 * 60 * 1000;
let OAuthController = class OAuthController {
    constructor(_adapters, _conn, _jwt) {
        this._adapters = _adapters;
        this._conn = _conn;
        this._jwt = _jwt;
        this._logger = new common_1.Logger('OAuthController');
    }
    async start(platformParam, token, req, res) {
        var _a;
        try {
            const platform = parsePlatform(platformParam);
            if (!['TWITTER', 'LINKEDIN', 'FACEBOOK', 'INSTAGRAM', 'YOUTUBE', 'THREADS'].includes(platform)) {
                throw new error_mapper_1.ServiceError('VALIDATION_ERROR', `${platform} does not support OAuth via this endpoint`);
            }
            if (!token) {
                throw new error_mapper_1.ServiceError('UNAUTHENTICATED', 'OAuth start requires ?token={jwt} query parameter');
            }
            let userId;
            try {
                const payload = this._jwt.verify(token);
                userId = payload.sub;
            }
            catch (_b) {
                throw new error_mapper_1.ServiceError('UNAUTHENTICATED', 'OAuth start: JWT invalid or expired — please log in again');
            }
            if (!userId) {
                throw new error_mapper_1.ServiceError('UNAUTHENTICATED', 'OAuth start: JWT missing sub (user id)');
            }
            const adapter = this._adapters.requireConfigured(platform);
            if (adapter.kind !== 'OAUTH' || !adapter.getAuthUrl || !adapter.exchangeCode || !adapter.getIdentity) {
                throw new error_mapper_1.ServiceError('INTERNAL', `${platform} adapter missing OAuth methods`);
            }
            const pkce = (0, pkce_1.generatePkcePair)();
            const state = (0, pkce_1.generateState)();
            const redirectUri = (0, oauth_redirect_1.buildOAuthRedirectUri)(req, platform, process.env.PUBLIC_APP_URL);
            const returnTo = (0, oauth_redirect_1.buildOAuthFrontendUrl)(req);
            const payload = {
                state,
                codeVerifier: pkce.code_verifier,
                platform,
                userId,
                returnTo,
                redirectUri,
            };
            const isHttps = (0, oauth_redirect_1.isHttpsRequest)(req);
            res.cookie(OAUTH_COOKIE_NAME, JSON.stringify(payload), {
                httpOnly: true,
                sameSite: 'lax',
                signed: true,
                maxAge: OAUTH_COOKIE_TTL_MS,
                secure: isHttps,
            });
            const authUrl = adapter.getAuthUrl(pkce, state, redirectUri);
            this._logger.log(`[OAuth start] platform=${platform}\n` +
                `  PUBLIC_APP_URL env    : ${JSON.stringify((_a = process.env.PUBLIC_APP_URL) !== null && _a !== void 0 ? _a : '<unset>')}\n` +
                `  request origin (xfwd) : ${(0, oauth_redirect_1.resolveRequestOrigin)(req)}\n` +
                `  redirect_uri SENT     : ${redirectUri}\n` +
                `  authorize URL         : ${authUrl}\n` +
                `  >>> redirect_uri SENT must EXACTLY match a URI registered in the platform console ` +
                `(Google Cloud Console / Meta Business login settings / LinkedIn console)`);
            res.redirect(302, authUrl);
        }
        catch (e) {
            if (e instanceof adapter_interface_1.PlatformNotConfiguredError) {
                throw new error_mapper_1.ServiceError('PLATFORM_NOT_CONFIGURED', e.message);
            }
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
    async callback(platformParam, code, state, req, res) {
        var _a, _b, _c;
        let returnTo = (0, oauth_redirect_1.buildOAuthFrontendUrl)(req);
        try {
            const platform = parsePlatform(platformParam);
            this._logger.log(`OAuth callback received for ${platform} (code present: ${!!code}, state present: ${!!state})`);
            if (!code || !state) {
                throw new error_mapper_1.ServiceError('BAD_STATE', 'Missing code or state in OAuth callback');
            }
            const cookieRaw = ((_a = req.signedCookies) !== null && _a !== void 0 ? _a : {})[OAUTH_COOKIE_NAME];
            if (!cookieRaw) {
                this._logger.error('OAuth state cookie missing — cookie was not stored. Check: (1) secure flag on localhost, (2) cookie-parser signed secret matches, (3) sameSite policy');
                throw new error_mapper_1.ServiceError('BAD_STATE', 'OAuth state cookie missing or expired. Please try connecting again.');
            }
            let cookie;
            try {
                cookie = JSON.parse(cookieRaw);
            }
            catch (_d) {
                throw new error_mapper_1.ServiceError('BAD_STATE', 'OAuth state cookie is corrupt');
            }
            returnTo = cookie.returnTo;
            if (!(0, pkce_1.verifyState)(state, cookie.state)) {
                throw new error_mapper_1.ServiceError('BAD_STATE', 'OAuth state mismatch — possible CSRF attack');
            }
            if (cookie.platform !== platform) {
                throw new error_mapper_1.ServiceError('BAD_STATE', `OAuth callback platform mismatch (expected ${cookie.platform}, got ${platform})`);
            }
            res.clearCookie(OAUTH_COOKIE_NAME);
            const adapter = this._adapters.requireConfigured(platform);
            if (!adapter.exchangeCode || !adapter.getIdentity) {
                throw new error_mapper_1.ServiceError('INTERNAL', `${platform} adapter missing OAuth methods`);
            }
            const redirectUri = cookie.redirectUri;
            if (!redirectUri) {
                throw new error_mapper_1.ServiceError('BAD_STATE', 'OAuth state cookie is missing the pinned redirect_uri — please try connecting again');
            }
            this._logger.log(`Exchanging code for tokens (redirectUri: ${redirectUri})...`);
            const tokens = await adapter.exchangeCode(code, {
                code_verifier: cookie.codeVerifier,
                code_challenge: '',
                code_challenge_method: 'S256',
            }, redirectUri);
            this._logger.log(`Token exchange succeeded. Fetching identity...`);
            const identity = await adapter.getIdentity(tokens);
            this._logger.log(`Identity fetched: id=${identity.id}, username=${identity.username}`);
            const userId = cookie.userId;
            if (!userId) {
                throw new error_mapper_1.ServiceError('UNAUTHENTICATED', 'OAuth callback: userId missing from state cookie — please try connecting again');
            }
            this._logger.log(`Saving OAuth connection for user ${userId}, platform ${platform}...`);
            const saved = await this._conn.saveOAuthConnection({
                userId,
                platform,
                tokens,
                identity,
                audit: {
                    ip: ((_c = (_b = req.headers['x-forwarded-for']) === null || _b === void 0 ? void 0 : _b.split(',')[0]) === null || _c === void 0 ? void 0 : _c.trim()) || req.ip,
                    userAgent: req.headers['user-agent'],
                },
            });
            this._logger.log(`✅ OAuth connection saved: id=${saved.platformUsername}`);
            const connectionsPath = process.env.OAUTH_FRONTEND_REDIRECT_PATH || '/connections';
            const redirectUrl = `${returnTo}${connectionsPath}?connected=${platform.toLowerCase()}&username=${encodeURIComponent(saved.platformUsername)}`;
            res.redirect(302, redirectUrl);
        }
        catch (e) {
            const errorMsg = e instanceof error_mapper_1.ServiceError ? e.message : (e instanceof Error ? e.message : 'OAuth callback failed');
            const errorStack = e instanceof Error ? e.stack : '';
            this._logger.error(`❌ OAuth callback failed: ${errorMsg}\n${errorStack || ''}`);
            const connectionsPath = process.env.OAUTH_FRONTEND_REDIRECT_PATH || '/connections';
            res.redirect(302, `${returnTo}${connectionsPath}?error=oauth_failed&message=${encodeURIComponent(errorMsg)}`);
        }
    }
};
exports.OAuthController = OAuthController;
tslib_1.__decorate([
    (0, common_1.Get)(':platform/start'),
    (0, common_1.HttpCode)(302),
    tslib_1.__param(0, (0, common_1.Param)('platform')),
    tslib_1.__param(1, (0, common_1.Query)('token')),
    tslib_1.__param(2, (0, common_1.Req)()),
    tslib_1.__param(3, (0, common_1.Res)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [String, String, Object, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], OAuthController.prototype, "start", null);
tslib_1.__decorate([
    (0, common_1.Get)(':platform/callback'),
    (0, common_1.HttpCode)(302),
    tslib_1.__param(0, (0, common_1.Param)('platform')),
    tslib_1.__param(1, (0, common_1.Query)('code')),
    tslib_1.__param(2, (0, common_1.Query)('state')),
    tslib_1.__param(3, (0, common_1.Req)()),
    tslib_1.__param(4, (0, common_1.Res)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [String, String, String, Object, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], OAuthController.prototype, "callback", null);
exports.OAuthController = OAuthController = tslib_1.__decorate([
    (0, common_1.Controller)('api/oauth'),
    tslib_1.__param(0, (0, common_1.Inject)(registry_1.AdapterRegistry)),
    tslib_1.__metadata("design:paramtypes", [registry_1.AdapterRegistry,
        connections_service_1.ConnectionsService,
        jwt_1.JwtService])
], OAuthController);
function parsePlatform(raw) {
    const upper = raw.toUpperCase();
    const parsed = schemas_1.PLATFORM_SCHEMA.safeParse(upper);
    if (!parsed.success) {
        throw new error_mapper_1.ServiceError('VALIDATION_ERROR', `Unknown platform: "${raw}"`);
    }
    return parsed.data;
}
//# sourceMappingURL=oauth.controller.js.map