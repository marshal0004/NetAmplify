// v15.2 regression tests: the 12/11 11:17 AM incident.
//
// Production log: "X media: https://…supabase.co/storage/v1/object/public/…
// .jpg is not a readable local /uploads file — tweet will be TEXT-ONLY."
//
// Root cause: Supabase-storage deployments save uploads as ABSOLUTE https
// URLs; _readMediaForApi only ever read local /uploads files and returned
// null for every external URL (a stale comment even claimed "fetch it
// (best-effort)" — no fetch existed). The API-first path therefore tweeted
// text-only whenever media lived on object storage.
//
// These tests run the REAL adapter.publish() API-first path with a stubbed
// GraphQL client that records what media it was handed, and a stubbed
// global fetch serving the external URL — proving the buffer fetched from
// the network reaches the X upload call.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { XCookieAdapter, type XCookieCredentials } from './x-cookie.adapter';

// Recorded by the GraphQL stub; asserted after publish.
let gqlMedia: { buffer?: Buffer; mimeType?: string } | null;
let gqlText: string | null;

vi.mock('./x-gql-client', () => ({
  postTweetViaGraphQL: async (
    _session: unknown,
    text: string,
    opts: { mediaBuffer?: Buffer; mediaMimeType?: string } | undefined,
  ) => {
    gqlText = text;
    gqlMedia = opts?.mediaBuffer ? { buffer: opts.mediaBuffer, mimeType: opts.mediaMimeType } : null;
    return { tweetId: '999888777', url: 'https://x.com/me/status/999888777' };
  },
  uploadMediaViaV11: async () => 'media-id-stub',
  XApiError: class XApiError extends Error {
    constructor(
      public status: number,
      public bodyText: string,
      public url: string,
      public phase: string,
    ) {
      super(`X API ${phase} failed: HTTP ${status}`);
    }
  },
}));

vi.mock('playwright', () => ({
  default: { chromium: {} },
  chromium: {},
}));

vi.mock('./chromium-binary', () => ({
  ensureChromiumAvailable: () => '/fake/chrome',
  findChromiumBinary: () => '/fake/chrome',
}));

const VALID_CREDS: XCookieCredentials = {
  authToken: 'a'.repeat(40),
  ct0: 'c'.repeat(40),
};

// 1x1 JPEG bytes — served by the stubbed fetch for external URLs.
const TINY_JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwcJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPDIzNP/AABEIAAEAAQMBIgACEQEDEQH/xAAfAAABBQEBAQEBAQAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drg4uLj5OXm5+jp6vHy8/T19vf4+fr/2gAMAwEAAhEDEQA/AJQA/9k=',
  'base64',
);

describe('publish() API-first path — external (Supabase) media URLs', () => {
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
    gqlMedia = null;
    gqlText = null;
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('fetches the external https URL and hands the buffer to the X upload call', async () => {
    const SUPABASE_URL =
      'https://cmxikdk0u.supabase.co/storage/v1/object/public/NetAmplify/cmur1965i000asbn27rmznnsa-t4LggZ5p21.jpg';
    let requestedUrl = '';
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      requestedUrl = String(input);
      return new Response(TINY_JPEG, {
        status: 200,
        headers: { 'content-type': 'image/jpeg' },
      });
    }) as typeof fetch;

    const adapter = new XCookieAdapter();
    const result = await adapter.publish(VALID_CREDS, {
      body: 'image from supabase',
      options: { imageUrl: SUPABASE_URL },
    });

    // Publish succeeded on the API-first path
    expect(result.id).toBe('999888777');
    // The adapter fetched the external URL itself
    expect(requestedUrl).toBe(SUPABASE_URL);
    // The fetched buffer + mime type reached the GraphQL media upload opts
    expect(gqlMedia).toBeTruthy();
    expect(gqlMedia?.mimeType).toBe('image/jpeg');
    expect(gqlMedia?.buffer?.length).toBe(TINY_JPEG.length);
    expect(gqlText).toBe('image from supabase');
  });

  it('falls back to the extension-derived mime type when the server says octet-stream', async () => {
    globalThis.fetch = (async () =>
      new Response(TINY_JPEG, {
        status: 200,
        headers: { 'content-type': 'application/octet-stream' },
      })) as typeof fetch;

    const adapter = new XCookieAdapter();
    await adapter.publish(VALID_CREDS, {
      body: 'octet stream case',
      options: { imageUrl: 'https://example.storage.com/object/public/pic.png' },
    });

    expect(gqlMedia?.mimeType).toBe('image/png');
  });

  it('a failed external fetch (HTTP 403) still publishes TEXT-ONLY (no throw)', async () => {
    globalThis.fetch = (async () => new Response('forbidden', { status: 403 })) as typeof fetch;

    const adapter = new XCookieAdapter();
    const result = await adapter.publish(VALID_CREDS, {
      body: 'fetch will fail',
      options: { imageUrl: 'https://example.storage.com/object/public/gone.jpg' },
    });

    expect(result.id).toBe('999888777');
    expect(gqlMedia).toBeNull(); // text-only, publish did not fail
  });

  it('zero-byte external response → text-only, no throw', async () => {
    globalThis.fetch = (async () =>
      new Response(Buffer.alloc(0), { status: 200, headers: { 'content-type': 'image/jpeg' } })) as typeof fetch;

    const adapter = new XCookieAdapter();
    const result = await adapter.publish(VALID_CREDS, {
      body: 'empty body case',
      options: { imageUrl: 'https://example.storage.com/object/public/empty.jpg' },
    });

    expect(result.id).toBe('999888777');
    expect(gqlMedia).toBeNull();
  });

  it('no media option at all → text-only (regression guard for the logging path)', async () => {
    const adapter = new XCookieAdapter();
    const result = await adapter.publish(VALID_CREDS, { body: 'no media' });

    expect(result.id).toBe('999888777');
    expect(gqlMedia).toBeNull();
    expect(gqlText).toBe('no media');
  });
});
