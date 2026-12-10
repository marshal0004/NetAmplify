"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const vitest_1 = require("vitest");
const oauth_redirect_1 = require("./oauth-redirect");
function req(headers = {}, protocol) {
    return {
        get: (name) => headers[name.toLowerCase()],
        protocol,
    };
}
(0, vitest_1.describe)('resolveRequestOrigin', () => {
    (0, vitest_1.it)('uses x-forwarded-proto + x-forwarded-host when present (ngrok case)', () => {
        const origin = (0, oauth_redirect_1.resolveRequestOrigin)(req({
            'x-forwarded-proto': 'https',
            'x-forwarded-host': 'subfrac-nonepigram.ngrok-free.dev',
        }));
        (0, vitest_1.expect)(origin).toBe('https://subfrac-nonepigram.ngrok-free.dev');
    });
    (0, vitest_1.it)('uses forwarded headers for the Vite xfwd dev case (localhost:4200)', () => {
        const origin = (0, oauth_redirect_1.resolveRequestOrigin)(req({
            'x-forwarded-proto': 'http',
            'x-forwarded-host': 'localhost:4200',
        }));
        (0, vitest_1.expect)(origin).toBe('http://localhost:4200');
    });
    (0, vitest_1.it)('falls back to req.protocol + host when no forwarded headers are set', () => {
        const origin = (0, oauth_redirect_1.resolveRequestOrigin)(req({ host: 'localhost:4200' }, 'http'));
        (0, vitest_1.expect)(origin).toBe('http://localhost:4200');
    });
    (0, vitest_1.it)('takes only the first value of a comma-separated forwarded header (proxy chain)', () => {
        const origin = (0, oauth_redirect_1.resolveRequestOrigin)(req({
            'x-forwarded-proto': 'https, http',
            'x-forwarded-host': 'client.example.com, proxy.internal',
        }));
        (0, vitest_1.expect)(origin).toBe('https://client.example.com');
    });
    (0, vitest_1.it)('falls back to localhost:4200 when nothing is present', () => {
        const origin = (0, oauth_redirect_1.resolveRequestOrigin)(req({}));
        (0, vitest_1.expect)(origin).toBe('http://localhost:4200');
    });
});
(0, vitest_1.describe)('buildOAuthRedirectUri', () => {
    (0, vitest_1.it)('follows the browsing origin — the state-cookie same-origin rule', () => {
        const uri = (0, oauth_redirect_1.buildOAuthRedirectUri)(req({ 'x-forwarded-proto': 'http', 'x-forwarded-host': 'localhost:4200' }), 'YOUTUBE');
        (0, vitest_1.expect)(uri).toBe('http://localhost:4200/api/oauth/youtube/callback');
    });
    (0, vitest_1.it)('follows the ngrok origin when browsing through the tunnel', () => {
        const uri = (0, oauth_redirect_1.buildOAuthRedirectUri)(req({
            'x-forwarded-proto': 'https',
            'x-forwarded-host': 'subfractional-nonepigrammatic-harmony.ngrok-free.dev',
        }), 'YOUTUBE');
        (0, vitest_1.expect)(uri).toBe('https://subfractional-nonepigrammatic-harmony.ngrok-free.dev/api/oauth/youtube/callback');
    });
    (0, vitest_1.it)('PUBLIC_APP_URL does NOT override a forwarded browsing origin — forcing it is the BAD_STATE incident', () => {
        const uri = (0, oauth_redirect_1.buildOAuthRedirectUri)(req({ 'x-forwarded-proto': 'http', 'x-forwarded-host': 'localhost:4200' }), 'YOUTUBE', 'https://subfractional-nonepigrammatic-harmony.ngrok-free.dev');
        (0, vitest_1.expect)(uri).toBe('http://localhost:4200/api/oauth/youtube/callback');
    });
    (0, vitest_1.it)('PUBLIC_APP_URL is the fallback when NO forwarded host is present (direct/backend-reached deployments)', () => {
        const uri = (0, oauth_redirect_1.buildOAuthRedirectUri)(req({ host: 'localhost:3000' }), 'YOUTUBE', 'https://my-prod.example.com');
        (0, vitest_1.expect)(uri).toBe('https://my-prod.example.com/api/oauth/youtube/callback');
    });
    (0, vitest_1.it)('YouTube follows the request origin — Google Error 400 redirect_uri_mismatch fix (origin was proxied to localhost:3000)', () => {
        const uri = (0, oauth_redirect_1.buildOAuthRedirectUri)(req({ 'x-forwarded-proto': 'http', 'x-forwarded-host': 'localhost:3000' }), 'YOUTUBE');
        (0, vitest_1.expect)(uri).toBe('http://localhost:3000/api/oauth/youtube/callback');
    });
    (0, vitest_1.it)('falls back to the request origin when PUBLIC_APP_URL is unset (pure-local dev)', () => {
        const uri = (0, oauth_redirect_1.buildOAuthRedirectUri)(req({ 'x-forwarded-proto': 'http', 'x-forwarded-host': 'localhost:4200' }), 'YOUTUBE');
        (0, vitest_1.expect)(uri).toBe('http://localhost:4200/api/oauth/youtube/callback');
    });
    (0, vitest_1.it)('Instagram falls back to the request origin when PUBLIC_APP_URL is unset (HTTPS origin)', () => {
        const uri = (0, oauth_redirect_1.buildOAuthRedirectUri)(req({ 'x-forwarded-proto': 'https', 'x-forwarded-host': 'my.ngrok-free.dev' }), 'INSTAGRAM');
        (0, vitest_1.expect)(uri).toBe('https://my.ngrok-free.dev/api/oauth/instagram/callback');
    });
    (0, vitest_1.it)('Instagram/Threads + PUBLIC_APP_URL unset + plain-http origin throws (Meta requires HTTPS)', () => {
        (0, vitest_1.expect)(() => (0, oauth_redirect_1.buildOAuthRedirectUri)(req({ 'x-forwarded-proto': 'http', 'x-forwarded-host': 'localhost:4200' }), 'INSTAGRAM')).toThrow(/PUBLIC_APP_URL/);
        (0, vitest_1.expect)(() => (0, oauth_redirect_1.buildOAuthRedirectUri)(req({ 'x-forwarded-proto': 'http', 'x-forwarded-host': 'localhost:4200' }), 'THREADS')).toThrow(/PUBLIC_APP_URL/);
    });
    (0, vitest_1.it)('throws mention PUBLIC_APP_URL still when Instagram browsed on plain http (no forwarded host)', () => {
        (0, vitest_1.expect)(() => (0, oauth_redirect_1.buildOAuthRedirectUri)(req({ 'x-forwarded-proto': 'http', 'x-forwarded-host': 'localhost:4200' }), 'INSTAGRAM')).toThrow(/HTTPS/);
    });
    (0, vitest_1.it)('strips a trailing slash from PUBLIC_APP_URL (avoids double-slash "Invalid redirect_uri")', () => {
        const uri = (0, oauth_redirect_1.buildOAuthRedirectUri)(req({ host: 'localhost:3000' }, 'http'), 'INSTAGRAM', 'https://my.ngrok-free.dev/');
        (0, vitest_1.expect)(uri).toBe('https://my.ngrok-free.dev/api/oauth/instagram/callback');
    });
    (0, vitest_1.it)('strips multiple trailing slashes from PUBLIC_APP_URL (Threads)', () => {
        const uri = (0, oauth_redirect_1.buildOAuthRedirectUri)(req({ host: 'localhost:3000' }, 'http'), 'THREADS', 'https://my.ngrok-free.dev///');
        (0, vitest_1.expect)(uri).toBe('https://my.ngrok-free.dev/api/oauth/threads/callback');
    });
});
(0, vitest_1.describe)('buildOAuthFrontendUrl', () => {
    (0, vitest_1.it)('returns the request origin (so the browser lands back where it started)', () => {
        (0, vitest_1.expect)((0, oauth_redirect_1.buildOAuthFrontendUrl)(req({ 'x-forwarded-proto': 'http', 'x-forwarded-host': 'localhost:4200' }))).toBe('http://localhost:4200');
    });
    (0, vitest_1.it)('does NOT force PUBLIC_APP_URL — it always follows the request origin', () => {
        (0, vitest_1.expect)((0, oauth_redirect_1.buildOAuthFrontendUrl)(req({ 'x-forwarded-proto': 'http', 'x-forwarded-host': 'localhost:4200' }))).toBe('http://localhost:4200');
    });
    (0, vitest_1.it)('returns the ngrok origin when the user is on ngrok (Instagram case)', () => {
        (0, vitest_1.expect)((0, oauth_redirect_1.buildOAuthFrontendUrl)(req({ 'x-forwarded-proto': 'https', 'x-forwarded-host': 'my.ngrok-free.dev' }))).toBe('https://my.ngrok-free.dev');
    });
});
(0, vitest_1.describe)('isHttpsRequest', () => {
    (0, vitest_1.it)('is true when x-forwarded-proto is https (ngrok)', () => {
        (0, vitest_1.expect)((0, oauth_redirect_1.isHttpsRequest)(req({ 'x-forwarded-proto': 'https' }))).toBe(true);
    });
    (0, vitest_1.it)('is true when direct protocol is https', () => {
        (0, vitest_1.expect)((0, oauth_redirect_1.isHttpsRequest)(req({}, 'https'))).toBe(true);
    });
    (0, vitest_1.it)('is false for plain localhost http', () => {
        (0, vitest_1.expect)((0, oauth_redirect_1.isHttpsRequest)(req({ 'x-forwarded-proto': 'http', 'x-forwarded-host': 'localhost:4200' }))).toBe(false);
    });
    (0, vitest_1.it)('takes the first proto in a comma-separated forwarded header', () => {
        (0, vitest_1.expect)((0, oauth_redirect_1.isHttpsRequest)(req({ 'x-forwarded-proto': 'https, http' }))).toBe(true);
        (0, vitest_1.expect)((0, oauth_redirect_1.isHttpsRequest)(req({ 'x-forwarded-proto': 'http, https' }))).toBe(false);
    });
});
//# sourceMappingURL=oauth-redirect.test.js.map