"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.resolveRequestOrigin = resolveRequestOrigin;
exports.buildOAuthRedirectUri = buildOAuthRedirectUri;
exports.buildOAuthFrontendUrl = buildOAuthFrontendUrl;
exports.isHttpsRequest = isHttpsRequest;
function resolveRequestOrigin(req) {
    const proto = (req.get('x-forwarded-proto') || req.protocol || 'http')
        .split(',')[0].trim();
    const host = (req.get('x-forwarded-host') || req.get('host') || 'localhost:4200')
        .split(',')[0].trim();
    return `${proto}://${host}`;
}
function buildOAuthRedirectUri(req, platform, publicAppUrl) {
    const forwardedHost = req.get('x-forwarded-host');
    const origin = forwardedHost
        ? resolveRequestOrigin(req)
        : publicAppUrl && publicAppUrl.trim() !== ''
            ? publicAppUrl.replace(/\/+$/, '')
            : resolveRequestOrigin(req);
    if ((platform === 'INSTAGRAM' || platform === 'THREADS') &&
        !origin.startsWith('https://')) {
        throw new Error(`The OAuth redirect origin (${origin}) is not HTTPS. ` +
            `Instagram/Threads require an HTTPS redirect URI — browse the app via HTTPS (e.g. an ngrok tunnel) or set PUBLIC_APP_URL to an HTTPS URL.`);
    }
    return `${origin}/api/oauth/${platform.toLowerCase()}/callback`;
}
function buildOAuthFrontendUrl(req) {
    return resolveRequestOrigin(req);
}
function isHttpsRequest(req) {
    const proto = (req.get('x-forwarded-proto') || req.protocol || 'http')
        .split(',')[0].trim();
    return proto === 'https';
}
//# sourceMappingURL=oauth-redirect.js.map