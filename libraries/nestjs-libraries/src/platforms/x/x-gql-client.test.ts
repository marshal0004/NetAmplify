/**
 * x-gql-client.test.ts + the adapter's API-first wiring (v14).
 *
 * Covers:
 *  1. generateTransactionId — deterministic port of twikit's algorithm.
 *  2. postTweetViaGraphQL — success: CreateTweet JSON → permalink; X's
 *     verbatim body is surfaced on non-2xx via XApiError; media
 *     INIT/APPEND/FINALIZE/STATUS sequence is issued in order.
 *  3. XCookieAdapter.publish — API-first: API success returns without
 *     launching a browser; API failure falls back to the DOM path.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

// The gql client is the module under test here — must NOT be mocked at the
// file level (unlike x-cookie.adapter.test.ts, which stubs it out).
// We instead inject fetchImpl.
import {
  postTweetViaGraphQL,
  generateTransactionId,
  XApiError,
  type XApiSession,
} from './x-gql-client';

// ---------------------------------------------------------------------------
// Deterministic fake fetch for the API tests. Sequence-aware.
// ---------------------------------------------------------------------------
interface Call {
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: string;
}

function fakeFetch(script: Array<{ match: RegExp; status: number; body: string }>) {
  const calls: Call[] = [];
  const impl = (async (url: any, init: any = {}) => {
    const call: Call = { method: init.method ?? 'GET', url: String(url), headers: init.headers ?? {}, body: init.body };
    calls.push(call);
    for (const s of script) {
      if (s.match.test(String(url))) {
        return {
          ok: s.status >= 200 && s.status < 300,
          status: s.status,
          text: async () => s.body,
          headers: new Map(),
        } as any;
      }
    }
    throw new Error(`unscripted fetch: ${url}`);
  }) as any;
  (impl as any).calls = calls;
  return impl as typeof fetch & { calls: Call[] };
}

const SESSION: XApiSession = { authToken: 'at-abc', ct0: 'ct0-xyz' };

const HOME_HTML = Buffer.from(
  '<html><head>' +
    '<meta name="twitter-site-verification" content="bWVudFUKAAAA">' + // base64 -> keyBytes
    '<path id="loading-x-anim-0" d="M4.1 7.1C1.9 5.2 0.5 2.2 1.7 1.7c1.8-.7 3.6.4 3.6.4L4.1 7.1z"/>' +
    '</head><body></body></html>',
).toString('base64'); // not used — we pass fetch that returns raw html below

describe('x-gql-client', () => {
  it('generateTransactionId matches the twikit shape: differs across seconds, random per call (parity with X real clients)', () => {
    const key = { keyBytes: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16], animationKey: 'abcdef0123' };
    const a = generateTransactionId('POST', '/i/api/graphql/x/CreateTweet', key, 1000);
    const b = generateTransactionId('POST', '/i/api/graphql/x/CreateTweet', key, 1000);
    const c = generateTransactionId('POST', '/i/api/graphql/x/CreateTweet', key, 1001);
    // twikit seeds each call with a random XOR byte — so two calls in the
    // same second differ (X's own clients do this too). Same second, same
    // path → same length; different second → different value.
    expect(a).not.toBe(b);
    expect(a).not.toBe(c);
    expect(a.length).toBeGreaterThan(10);
    expect(a.length).toBe(b.length);
  });

  it('postTweetViaGraphQL success: CreateTweet JSON → permalink; no media entities when no media', async () => {
    const f = fakeFetch([
      { match: /x\.com\/$/, status: 200, body: '<html><head></head><body></body></html>' }, // home (no verification meta → no txn id, fine)
      {
        match: /i\/api\/graphql\/.+\/CreateTweet/,
        status: 200,
        body: JSON.stringify({
          data: {
            create_tweet: {
              tweet_results: {
                result: {
                  rest_id: '2095926963194253312',
                  legacy: { full_text: 'Hello world', id_str: '2095926963194253312' },
                  core: { user_results: { result: { legacy: { screen_name: 'testuser' } } } },
                },
              },
            },
          },
        }),
      },
    ]);
    const res = await postTweetViaGraphQL(SESSION, 'Hello world', { fetchImpl: f });
    expect(res.tweetId).toBe('2095926963194253312');
    expect(res.url).toBe('https://x.com/testuser/status/2095926963194253312');
    const createCall = f.calls.find((c) => c.url.includes('CreateTweet'));
    expect(createCall).toBeTruthy();
    expect(createCall!.headers['X-Csrf-Token']).toBe('ct0-xyz');
    expect(createCall!.headers['Cookie']).toContain('auth_token=at-abc');
    const parsed = JSON.parse(createCall!.body!);
    expect(parsed.variables.tweet_text).toBe('Hello world');
    expect(parsed.variables.media.media_entities).toEqual([]);
  });

  it('postTweetViaGraphQL surfaces X\'s verbatim body on non-2xx (no guessed messages)', async () => {
    const f = fakeFetch([
      { match: /x\.com\/$/, status: 200, body: '<html></html>' },
      {
        match: /CreateTweet/,
        status: 403,
        body: JSON.stringify({ errors: [{ code: 37, message: 'You are not authorized to perform this action.' }] }),
      },
    ]);
    await expect(postTweetViaGraphQL(SESSION, 'Hi', { fetchImpl: f })).rejects.toThrow(XApiError);
    try {
      await postTweetViaGraphQL(SESSION, 'Hi', { fetchImpl: f });
    } catch (e: any) {
      expect(e.status).toBe(403);
      expect(e.bodyText).toContain('not authorized');
      expect(e.message).toContain('verbatim body');
    }
  });

  it('media path: INIT → APPEND → FINALIZE → CreateTweet, in order, with media_id threaded through', async () => {
    const f = fakeFetch([
      { match: /x\.com\/$/, status: 200, body: '<html></html>' },
      { match: /command=INIT/, status: 200, body: JSON.stringify({ media_id: '19123' }) },
      { match: /command=APPEND/, status: 200, body: '' },
      { match: /command=FINALIZE/, status: 200, body: JSON.stringify({ media_id: '19123', processing_info: { state: 'succeeded' } }) },
      {
        match: /CreateTweet/,
        status: 200,
        body: JSON.stringify({
          data: { create_tweet: { tweet_results: { result: { rest_id: '99', core: { user_results: { result: { legacy: { screen_name: 'u' } } } } } } } },
        }),
      },
    ]);
    const res = await postTweetViaGraphQL(SESSION, 'With media', {
      fetchImpl: f,
      mediaBuffer: Buffer.from('fakejpegbytes'),
      mediaMimeType: 'image/jpeg',
    });
    expect(res.tweetId).toBe('99');
    const order = f.calls
      .map((c) => (c.url.match(/command=(INIT|APPEND|FINALIZE)/)?.[1] || (c.url.includes('CreateTweet') ? 'CreateTweet' : 'other')))
      .filter((s) => s !== 'other');
    expect(order).toEqual(['INIT', 'APPEND', 'FINALIZE', 'CreateTweet']);
    const init = f.calls.find((c) => c.url.includes('command=INIT'));
    expect(init!.url).toContain('media_category=tweet_image');
    expect(init!.url).toContain('total_bytes=13'); // 'fakejpegbytes'.length
    const create = f.calls.find((c) => c.url.includes('CreateTweet'));
    expect(JSON.parse(create!.body!).variables.media.media_entities).toEqual([
      { media_id_string: '19123', tagged_user_ids: [] },
    ]);
  });
});

// ---------------------------------------------------------------------------
// Adapter wiring: API-first with DOM fallback.
// ---------------------------------------------------------------------------
describe('XCookieAdapter.publish — v14 API-first wiring', () => {
  it('API success → returns the permalink WITHOUT launching a browser', async () => {
    vi.resetModules();
    vi.doMock('./x-gql-client', () => ({
      postTweetViaGraphQL: async () => ({ tweetId: '1', url: 'https://x.com/u/status/1', text: 'x' }),
      XApiError: class extends Error { constructor(public status: number) { super('x'); } },
    }));
    vi.doMock('playwright', () => {
      throw new Error('browser must NOT be launched on the API success path');
    });
    try {
      const { XCookieAdapter: A } = await import('./x-cookie.adapter');
      const adapter = new A();
      const res = await adapter.publish(
        { authToken: 'a', ct0: 'c' } as any,
        { body: 'Hello', options: {} } as any,
      );
      expect(res.ok).toBeUndefined(); // PublishResult has no ok field
      expect(res.id).toBe('1');
      expect(res.url).toBe('https://x.com/u/status/1');
    } finally {
      vi.doUnmock('./x-gql-client');
      vi.doUnmock('playwright');
    }
  });

  it('API failure (non-auth, e.g. 5xx) → falls back to the DOM publish path (browser launched, existing machinery runs)', async () => {
    vi.resetModules();
    // Reuse the DOM-path fake from the main test file by importing its mock
    // style: minimal fake that lets publish() reach the editor step.
    let browserLaunched = false;
    vi.doMock('./x-gql-client', () => ({
      postTweetViaGraphQL: async () => {
        // 502 — a transient edge error, NOT an auth verdict: must fall back.
        throw new XApiErrorLike(502, '<html>Bad Gateway</html>');
      },
      XApiError: XApiErrorLike,
    }));
    class XApiErrorLike extends Error {
      constructor(public status: number, public bodyText: string) {
        super(`X API CreateTweet failed: HTTP ${status} — verbatim body: ${bodyText}`);
      }
    }
    vi.doMock('playwright', () => {
      browserLaunched = true;
      throw new Error('not a real playwright mock — see below');
    });
    try {
      const { XCookieAdapter: A } = await import('./x-cookie.adapter');
      const adapter = new A();
      // The DOM fallback's FIRST step is importing playwright — our throwing
      // mock makes that surface as "Playwright is not installed", which is
      // thrown ONLY on the DOM path. Reaching it proves the API error was
      // not rethrown directly, i.e. the fallback really ran.
      await expect(
        adapter.publish({ authToken: 'a', ct0: 'c' } as any, { body: 'Hello' } as any),
      ).rejects.toThrow(/Playwright is not installed/);
      expect(browserLaunched).toBe(true);
    } finally {
      vi.doUnmock('./x-gql-client');
      vi.doUnmock('playwright');
    }
  });

  it('API 401/403 → fast-fail AUTH with X\'s verbatim body; NO browser run, NO DOM fallback', async () => {
    vi.resetModules();
    let browserLaunched = false;
    vi.doMock('./x-gql-client', () => ({
      postTweetViaGraphQL: async () => {
        // 403 — X's verdict on the session cookies themselves. Same cookies
        // drive the DOM path, so a browser run could only rediscover this.
        throw new XApiErrorLike(403, '{"errors":[{"code":37,"message":"Your account could not be authenticated"}]}');
      },
      XApiError: XApiErrorLike,
    }));
    class XApiErrorLike extends Error {
      constructor(public status: number, public bodyText: string) {
        super(`X API CreateTweet failed: HTTP ${status} — verbatim body: ${bodyText}`);
      }
    }
    vi.doMock('playwright', () => {
      browserLaunched = true;
      throw new Error('dom path must NOT run on an API auth verdict');
    });
    try {
      const { XCookieAdapter: A } = await import('./x-cookie.adapter');
      const { PublishError: PE2 } = await import('../adapter.interface');
      const adapter = new A();
      const rejection = adapter.publish(
        { authToken: 'a', ct0: 'c' } as any,
        { body: 'Hello' } as any,
      );
      // The error must be a PublishError of class AUTH carrying the HTTP
      // status and X's body text — that text is what the worker writes into
      // the PostTarget error column and the reconnect banner shows.
      await expect(rejection).rejects.toThrow(
        /HTTP 403.*Your account could not be authenticated/s,
      );
      await expect(rejection).rejects.toBeInstanceOf(PE2);
      expect(browserLaunched).toBe(false);
    } finally {
      vi.doUnmock('./x-gql-client');
      vi.doUnmock('playwright');
    }
  });

  it('kill-switch X_PUBLISH_API_FIRST=0 skips the API path entirely', async () => {
    vi.resetModules();
    process.env.X_PUBLISH_API_FIRST = '0';
    let apiCalled = false;
    vi.doMock('./x-gql-client', () => ({
      postTweetViaGraphQL: async () => {
        apiCalled = true;
        throw new Error('unreachable');
      },
      XApiError: class extends Error {},
    }));
    vi.doMock('playwright', () => {
      throw new Error('dom path (expected)');
    });
    try {
      const { XCookieAdapter: A } = await import('./x-cookie.adapter');
      const adapter = new A();
      await expect(
        adapter.publish({ authToken: 'a', ct0: 'c' } as any, { body: 'Hello' } as any),
      ).rejects.toThrow();
      expect(apiCalled).toBe(false);
    } finally {
      delete process.env.X_PUBLISH_API_FIRST;
      vi.doUnmock('./x-gql-client');
      vi.doUnmock('playwright');
    }
  });
});
