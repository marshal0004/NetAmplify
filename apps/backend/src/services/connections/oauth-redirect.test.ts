// /home/z/my-project/netamplify-app/apps/backend/src/services/connections/oauth-redirect.test.ts
// Vitest unit tests for the OAuth redirect-URI / frontend-URL helpers.
//
// These tests pin down the platform-aware behaviour that lets Facebook +
// LinkedIn work over plain localhost (no ngrok domain in FB App Domains or the
// LinkedIn console needed) while Instagram keeps using PUBLIC_APP_URL (HTTPS,
// required by Meta).

import { describe, it, expect } from 'vitest';
import type { Platform } from '@prisma/client';
import {
  buildOAuthFrontendUrl,
  buildOAuthRedirectUri,
  isHttpsRequest,
  resolveRequestOrigin,
  type HeaderSource,
} from './oauth-redirect';

/** Build a HeaderSource from a headers map + optional direct protocol. */
function req(
  headers: Record<string, string | undefined> = {},
  protocol?: string,
): HeaderSource {
  return {
    get: (name: string) => headers[name.toLowerCase()],
    protocol,
  };
}

describe('resolveRequestOrigin', () => {
  it('uses x-forwarded-proto + x-forwarded-host when present (ngrok case)', () => {
    const origin = resolveRequestOrigin(
      req({
        'x-forwarded-proto': 'https',
        'x-forwarded-host': 'subfrac-nonepigram.ngrok-free.dev',
      }),
    );
    expect(origin).toBe('https://subfrac-nonepigram.ngrok-free.dev');
  });

  it('uses forwarded headers for the Vite xfwd dev case (localhost:4200)', () => {
    const origin = resolveRequestOrigin(
      req({
        'x-forwarded-proto': 'http',
        'x-forwarded-host': 'localhost:4200',
      }),
    );
    expect(origin).toBe('http://localhost:4200');
  });

  it('falls back to req.protocol + host when no forwarded headers are set', () => {
    const origin = resolveRequestOrigin(req({ host: 'localhost:4200' }, 'http'));
    expect(origin).toBe('http://localhost:4200');
  });

  it('takes only the first value of a comma-separated forwarded header (proxy chain)', () => {
    const origin = resolveRequestOrigin(
      req({
        'x-forwarded-proto': 'https, http',
        'x-forwarded-host': 'client.example.com, proxy.internal',
      }),
    );
    expect(origin).toBe('https://client.example.com');
  });

  it('falls back to localhost:4200 when nothing is present', () => {
    const origin = resolveRequestOrigin(req({}));
    expect(origin).toBe('http://localhost:4200');
  });
});

describe('buildOAuthRedirectUri', () => {
  it('follows the browsing origin — the state-cookie same-origin rule', () => {
    // The OAuth state cookie is set by /start on the origin the browser is
    // on. The redirect_uri MUST point at that same origin or the callback
    // lands elsewhere and the cookie is never sent back (BAD_STATE incident).
    // Both the Next.js rewrite (apps/web) and the Vite xfwd proxy
    // (apps/frontend) forward x-forwarded-host/-proto, so the request origin
    // IS the browsing origin.
    const uri = buildOAuthRedirectUri(
      req({ 'x-forwarded-proto': 'http', 'x-forwarded-host': 'localhost:4200' }),
      'YOUTUBE',
    );
    expect(uri).toBe('http://localhost:4200/api/oauth/youtube/callback');
  });

  it('follows the ngrok origin when browsing through the tunnel', () => {
    const uri = buildOAuthRedirectUri(
      req({
        'x-forwarded-proto': 'https',
        'x-forwarded-host': 'subfractional-nonepigrammatic-harmony.ngrok-free.dev',
      }),
      'YOUTUBE',
    );
    expect(uri).toBe(
      'https://subfractional-nonepigrammatic-harmony.ngrok-free.dev/api/oauth/youtube/callback',
    );
  });

  it('PUBLIC_APP_URL does NOT override a forwarded browsing origin — forcing it is the BAD_STATE incident', () => {
    // Browser browses localhost:4200, PUBLIC_APP_URL is the ngrok tunnel.
    // Forcing the tunnel URI sends the callback to ngrok while the state
    // cookie sits on localhost → cookie never sent → BAD_STATE. The browsing
    // origin (forwarded host) must win.
    const uri = buildOAuthRedirectUri(
      req({ 'x-forwarded-proto': 'http', 'x-forwarded-host': 'localhost:4200' }),
      'YOUTUBE',
      'https://subfractional-nonepigrammatic-harmony.ngrok-free.dev',
    );
    expect(uri).toBe('http://localhost:4200/api/oauth/youtube/callback');
  });

  it('PUBLIC_APP_URL is the fallback when NO forwarded host is present (direct/backend-reached deployments)', () => {
    const uri = buildOAuthRedirectUri(
      req({ host: 'localhost:3000' }),
      'YOUTUBE',
      'https://my-prod.example.com',
    );
    expect(uri).toBe('https://my-prod.example.com/api/oauth/youtube/callback');
  });

  it('YouTube follows the request origin — Google Error 400 redirect_uri_mismatch fix (origin was proxied to localhost:3000)', () => {
    // Behind the Vite dev proxy WITHOUT xfwd (changeOrigin only), the
    // reconstructed request origin is ALWAYS http://localhost:3000 — which
    // the Google Cloud Console never had registered. With xfwd: true (the
    // actual config) the browsing origin survives and this test pins that.
    const uri = buildOAuthRedirectUri(
      // exactly the headers from the production incident log
      req({ 'x-forwarded-proto': 'http', 'x-forwarded-host': 'localhost:3000' }),
      'YOUTUBE',
    );
    expect(uri).toBe('http://localhost:3000/api/oauth/youtube/callback');
  });

  it('falls back to the request origin when PUBLIC_APP_URL is unset (pure-local dev)', () => {
    const uri = buildOAuthRedirectUri(
      req({ 'x-forwarded-proto': 'http', 'x-forwarded-host': 'localhost:4200' }),
      'YOUTUBE',
    );
    expect(uri).toBe('http://localhost:4200/api/oauth/youtube/callback');
  });

  it('Instagram falls back to the request origin when PUBLIC_APP_URL is unset (HTTPS origin)', () => {
    const uri = buildOAuthRedirectUri(
      req({ 'x-forwarded-proto': 'https', 'x-forwarded-host': 'my.ngrok-free.dev' }),
      'INSTAGRAM',
    );
    expect(uri).toBe('https://my.ngrok-free.dev/api/oauth/instagram/callback');
  });

  it('Instagram/Threads + PUBLIC_APP_URL unset + plain-http origin throws (Meta requires HTTPS)', () => {
    expect(() =>
      buildOAuthRedirectUri(
        req({ 'x-forwarded-proto': 'http', 'x-forwarded-host': 'localhost:4200' }),
        'INSTAGRAM',
      ),
    ).toThrow(/PUBLIC_APP_URL/);
    expect(() =>
      buildOAuthRedirectUri(
        req({ 'x-forwarded-proto': 'http', 'x-forwarded-host': 'localhost:4200' }),
        'THREADS',
      ),
    ).toThrow(/PUBLIC_APP_URL/);
  });

  it('throws mention PUBLIC_APP_URL still when Instagram browsed on plain http (no forwarded host)', () => {
    expect(() =>
      buildOAuthRedirectUri(
        req({ 'x-forwarded-proto': 'http', 'x-forwarded-host': 'localhost:4200' }),
        'INSTAGRAM',
      ),
    ).toThrow(/HTTPS/);
  });

  it('strips a trailing slash from PUBLIC_APP_URL (avoids double-slash "Invalid redirect_uri")', () => {
    // If the user sets PUBLIC_APP_URL="https://my.ngrok-free.dev/" (with a
    // trailing slash) and there is no forwarded host (fallback branch), we
    // must send
    //   "https://my.ngrok-free.dev/api/oauth/instagram/callback"
    // NOT
    //   "https://my.ngrok-free.dev//api/oauth/instagram/callback"  (double slash)
    // Platforms byte-match the registered URI and reject the double-slash
    // form at the authorize step with "Invalid redirect_uri".
    const uri = buildOAuthRedirectUri(
      req({ host: 'localhost:3000' }, 'http'),
      'INSTAGRAM',
      'https://my.ngrok-free.dev/',
    );
    expect(uri).toBe(
      'https://my.ngrok-free.dev/api/oauth/instagram/callback',
    );
  });

  it('strips multiple trailing slashes from PUBLIC_APP_URL (Threads)', () => {
    const uri = buildOAuthRedirectUri(
      req({ host: 'localhost:3000' }, 'http'),
      'THREADS',
      'https://my.ngrok-free.dev///',
    );
    expect(uri).toBe('https://my.ngrok-free.dev/api/oauth/threads/callback');
  });
});

describe('buildOAuthFrontendUrl', () => {
  it('returns the request origin (so the browser lands back where it started)', () => {
    expect(
      buildOAuthFrontendUrl(req({ 'x-forwarded-proto': 'http', 'x-forwarded-host': 'localhost:4200' })),
    ).toBe('http://localhost:4200');
  });

  it('does NOT force PUBLIC_APP_URL — it always follows the request origin', () => {
    // Crucial for FB/LinkedIn: the post-OAuth redirect must go to localhost,
    // not ngrok, or the dashboard won't load.
    expect(
      buildOAuthFrontendUrl(req({ 'x-forwarded-proto': 'http', 'x-forwarded-host': 'localhost:4200' })),
    ).toBe('http://localhost:4200');
  });

  it('returns the ngrok origin when the user is on ngrok (Instagram case)', () => {
    expect(
      buildOAuthFrontendUrl(req({ 'x-forwarded-proto': 'https', 'x-forwarded-host': 'my.ngrok-free.dev' })),
    ).toBe('https://my.ngrok-free.dev');
  });
});

describe('isHttpsRequest', () => {
  it('is true when x-forwarded-proto is https (ngrok)', () => {
    expect(isHttpsRequest(req({ 'x-forwarded-proto': 'https' }))).toBe(true);
  });

  it('is true when direct protocol is https', () => {
    expect(isHttpsRequest(req({}, 'https'))).toBe(true);
  });

  it('is false for plain localhost http', () => {
    expect(
      isHttpsRequest(req({ 'x-forwarded-proto': 'http', 'x-forwarded-host': 'localhost:4200' })),
    ).toBe(false);
  });

  it('takes the first proto in a comma-separated forwarded header', () => {
    expect(isHttpsRequest(req({ 'x-forwarded-proto': 'https, http' }))).toBe(true);
    expect(isHttpsRequest(req({ 'x-forwarded-proto': 'http, https' }))).toBe(false);
  });
});
