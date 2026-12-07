// /home/z/my-project/netamplify-app/apps/backend/src/services/connections/oauth-redirect.ts
// NetAmplify — pure helpers for OAuth redirect URI + frontend URL resolution.
//
// Extracted from OAuthController so the platform-aware redirect logic is unit
// testable without standing up the full Nest request pipeline. The controller
// delegates to these helpers.
//
// Design (postiz/postflare pattern — a CONFIGURED base URL, never request
// headers, is the source of truth for the redirect_uri):
//   - The redirect_uri sent to the platform's authorize endpoint MUST be
//     registered in that platform's console (Google Cloud Console, Meta
//     Business login settings, LinkedIn console...). Consoles hold ONE
//     configured value per environment; deriving it per-request from proxy
//     headers produces whatever origin the last hop happened to forward —
//     through the Vite dev proxy (changeOrigin) that is always
//     http://localhost:3000, which is NOT what any console has registered
//     when the app is served through the ngrok tunnel. That mismatch was the
//     root cause of Google's "Error 400: redirect_uri_mismatch" on YouTube
//     connect.
//   - Therefore: PUBLIC_APP_URL (the ngrok tunnel in dev, the prod URL in
//     prod) wins for EVERY platform. The request origin is used ONLY when
//     PUBLIC_APP_URL is unset (pure-local development without a tunnel).
//   - Instagram + Threads additionally REQUIRE HTTPS redirect URIs (Meta
//     rejects http://localhost), so with PUBLIC_APP_URL unset they reject a
//     plain-http origin — same behavior as before.
//
// Why forwarded headers still matter:
//   The frontend URL (where the BROWSER lands after OAuth) must follow the
//   origin the browser is actually on — that stays request-derived. ngrok and
//   Vite's xfwd proxy set x-forwarded-proto / x-forwarded-host.

import type { Platform } from '@prisma/client';

/** Minimal header-reader shape (works with Express Request or a plain object). */
export interface HeaderSource {
  get(name: string): string | undefined;
  protocol?: string;
}

/**
 * Resolve the origin the user's browser is actually on, from forwarded headers
 * first (set by ngrok + Vite's xfwd), falling back to the direct protocol/host.
 * Forwarded headers can be comma-separated lists when proxies chain; we take
 * the first (leftmost = original client).
 */
export function resolveRequestOrigin(req: HeaderSource): string {
  const proto = (req.get('x-forwarded-proto') || req.protocol || 'http')
    .split(',')[0].trim();
  const host = (req.get('x-forwarded-host') || req.get('host') || 'localhost:4200')
    .split(',')[0].trim();
  return `${proto}://${host}`;
}

/**
 * Build the OAuth redirect URI (where the platform sends the browser callback).
 *
 * Precedence (postiz's FRONTEND_URL / postflare's redirectUriFor(base) pattern):
 *   1. PUBLIC_APP_URL env — the registered public origin (ngrok tunnel in
 *      dev, prod URL in prod). Used for ALL platforms, because every console
 *      (Google, Meta, LinkedIn, Twitter) registers this exact URI and the
 *      authorize-step redirect_uri must byte-match it. This is also the only
 *      host guaranteed to be HTTPS, which Instagram/Threads require.
 *   2. Request origin — only when PUBLIC_APP_URL is unset (pure-local dev
 *      with no tunnel). Instagram + Threads reject plain http in this case
 *      (Meta requires HTTPS), which is the historical behavior.
 *
 * The trailing-slash strip matters: PUBLIC_APP_URL="https://x.ngrok-free.dev/"
 * must not produce "...dev//api/oauth/..." — platforms byte-match the
 * registered URI and reject the double slash.
 */
export function buildOAuthRedirectUri(
  req: HeaderSource,
  platform: Platform,
  publicAppUrl?: string,
): string {
  const requestOrigin = resolveRequestOrigin(req);
  if (publicAppUrl) {
    const base = publicAppUrl.replace(/\/+$/, '');
    return `${base}/api/oauth/${platform.toLowerCase()}/callback`;
  }
  // No PUBLIC_APP_URL configured — fall back to the request origin. Keep the
  // Meta-family HTTPS guarantee: Instagram/Threads cannot use a plain-http
  // localhost origin, so fail loud and early instead of sending Google/Meta a
  // redirect_uri they will reject at the authorize step.
  if (
    (platform === 'INSTAGRAM' || platform === 'THREADS') &&
    !requestOrigin.startsWith('https://')
  ) {
    throw new Error(
      `PUBLIC_APP_URL is not set and the request origin (${requestOrigin}) is not HTTPS. ` +
        `Instagram/Threads require an HTTPS redirect URI — set PUBLIC_APP_URL (e.g. an ngrok tunnel).`,
    );
  }
  return `${requestOrigin}/api/oauth/${platform.toLowerCase()}/callback`;
}

/**
 * Build the frontend URL the browser is redirected to after OAuth completes.
 * Always the request's actual origin — the user lands back on the host they
 * started from (localhost:4200 in dev, prod URL in prod, ngrok when tunneled).
 */
export function buildOAuthFrontendUrl(req: HeaderSource): string {
  return resolveRequestOrigin(req);
}

/**
 * Whether the request arrived over HTTPS (used to set the Secure flag on the
 * OAuth state cookie). True when the forwarded proto or the direct proto is https.
 */
export function isHttpsRequest(req: HeaderSource): boolean {
  const proto = (req.get('x-forwarded-proto') || req.protocol || 'http')
    .split(',')[0].trim();
  return proto === 'https';
}
