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
 * PRIMARY RULE — the redirect_uri MUST be on the SAME origin the browser is
 * browsing on, because the OAuth state cookie is set by the /start response
 * on that origin, and cookies are only sent back on the same origin. If the
 * redirect_uri points at a different origin (e.g. browser on
 * http://localhost:4200 but redirect_uri on the ngrok tunnel), the callback
 * lands on the other origin, the browser never sends the state cookie, and
 * the flow dies with "OAuth state cookie missing" (BAD_STATE). This is the
 * localhost:4200 + PUBLIC_APP_URL=ngrok incident.
 *
 * Both proxies in front of the backend preserve the browsing origin:
 *   - apps/web's Next.js rewrite forwards x-forwarded-host/-proto,
 *   - apps/frontend's Vite proxy uses xfwd: true.
 * So the request origin IS the browsing origin in all supported setups.
 *
 * Precedence:
 *   1. Request origin when x-forwarded-host is present (proxied request) —
 *      the same-origin rule above; always correct for both dev setups.
 *   2. PUBLIC_APP_URL env — fallback when NO forwarded host is present
 *      (backend reached directly / behind a plain load balancer that does
 *      not forward x-forwarded-host). The registered public origin.
 *   3. Direct request host — pure-local no-proxy dev.
 *
 * Instagram + Threads additionally REQUIRE HTTPS redirect URIs (Meta rejects
 * http://localhost) — enforced in both branches.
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
  // Same-origin rule first: when the request arrives through the frontend
  // proxy (Next.js rewrite / Vite xfwd), x-forwarded-host carries the origin
  // the BROWSER is on. The redirect_uri MUST be that origin, or the state
  // cookie set by /start on the browsing origin is never sent back on the
  // callback origin (BAD_STATE). Note this deliberately does NOT let
  // PUBLIC_APP_URL override a known browsing origin — forcing the tunnel
  // URI while the browser is on localhost is exactly the BAD_STATE incident.
  const forwardedHost = req.get('x-forwarded-host');
  const origin = forwardedHost
    ? resolveRequestOrigin(req)
    : publicAppUrl && publicAppUrl.trim() !== ''
      ? publicAppUrl.replace(/\/+$/, '')
      : resolveRequestOrigin(req);
  if (
    (platform === 'INSTAGRAM' || platform === 'THREADS') &&
    !origin.startsWith('https://')
  ) {
    throw new Error(
      `The OAuth redirect origin (${origin}) is not HTTPS. ` +
        `Instagram/Threads require an HTTPS redirect URI — browse the app via HTTPS (e.g. an ngrok tunnel) or set PUBLIC_APP_URL to an HTTPS URL.`,
    );
  }
  return `${origin}/api/oauth/${platform.toLowerCase()}/callback`;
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
