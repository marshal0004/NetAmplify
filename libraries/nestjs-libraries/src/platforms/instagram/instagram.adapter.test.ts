// /home/z/my-project/netamplify-app/libraries/nestjs-libraries/src/platforms/instagram/instagram.adapter.test.ts
// Vitest unit tests for InstagramAdapter (TRUE Standalone OAuth).
//
// Covers:
//   - configured() — env var presence
//   - getAuthUrl() — Instagram authorize URL + HTTPS enforcement
//   - exchangeCode() — token exchange + long-lived upgrade
//   - getIdentity() — profile fetch + personal account rejection
//   - publish() — two-step Content Publishing API (create container + publish)

import { describe, it, expect, beforeEach, afterEach, beforeAll, vi } from 'vitest';
import sharp from 'sharp';
import { InstagramAdapter, rewriteLocalhostUrlForMeta } from './instagram.adapter';
import { PublishError } from '../adapter.interface';

/**
 * A real 1080x1080 (1:1) JPEG, generated once — inside IG's supported feed
 * range (0.8–1.91), so normalizeInstagramImage decodes it, sees it is valid,
 * and returns null (no padding) — the ORIGINAL media URL is then sent to the
 * Graph API. This mirrors production, where the adapter fetches the media
 * URL before creating the container.
 */
let IN_RANGE_JPEG: Buffer;

beforeAll(async () => {
  IN_RANGE_JPEG = await sharp({
    create: { width: 1080, height: 1080, channels: 3, background: { r: 64, g: 64, b: 64 } },
  })
    .jpeg()
    .toBuffer();
});

/** Build a mock fetch Response for a Graph API call (json body). */
function mockResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(),
    json: async () => body,
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
    arrayBuffer: async () =>
      typeof body === 'string' ? Buffer.from(body) : Buffer.from(JSON.stringify(body)),
  } as Response;
}

/** Build a mock fetch Response for a MEDIA fetch (serves the in-range JPEG bytes). */
function mediaResponse(): Response {
  return {
    ok: true,
    status: 200,
    headers: new Headers(),
    json: async () => ({}),
    text: async () => '',
    arrayBuffer: async () => IN_RANGE_JPEG,
  } as Response;
}

/**
 * fetch mock with URL dispatch, matching the adapter's real call order:
 *   1. media-URL fetch (normalizeInstagramImage) → in-range JPEG bytes
 *   2. Graph API calls → the queued create/publish Responses in order
 */
function graphFetchMock(opts: { create: Response; publish?: Response }) {
  const apiQueue = [opts.create, ...(opts.publish ? [opts.publish] : [])];
  return vi.fn((url: string | URL | Request) => {
    const u = String(url);
    if (u.includes('graph.instagram.com')) {
      const next = apiQueue.shift();
      if (!next) return Promise.resolve(mockResponse(500, 'no more mocked graph responses'));
      return Promise.resolve(next);
    }
    return Promise.resolve(mediaResponse());
  });
}

/** Extract the /media create call from a graphFetchMock (exact URL match). */
function createCallOf(fetchMock: ReturnType<typeof vi.fn>) {
  const call = fetchMock.mock.calls.find(
    ([u]) => String(u) === 'https://graph.instagram.com/v21.0/17841405822304914/media',
  );
  if (!call) throw new Error('no /media create call was made');
  return call;
}

/** Extract the /media_publish call from a graphFetchMock. */
function publishCallOf(fetchMock: ReturnType<typeof vi.fn>) {
  const call = fetchMock.mock.calls.find(([u]) => String(u).includes('/media_publish'));
  if (!call) throw new Error('no /media_publish call was made');
  return call;
}

const REDIRECT_URI_HTTPS = 'https://test-tunnel.ngrok-free.app/api/oauth/instagram/callback';
const REDIRECT_URI_HTTP = 'http://localhost:4200/api/oauth/instagram/callback';

describe('InstagramAdapter', () => {
  let adapter: InstagramAdapter;
  const originalEnv = { ...process.env };

  beforeEach(() => {
    adapter = new InstagramAdapter();
    process.env.INSTAGRAM_APP_ID = '1782847289700445';
    process.env.INSTAGRAM_APP_SECRET = 'test-ig-app-secret';
    delete process.env.FACEBOOK_APP_ID;
    delete process.env.FACEBOOK_APP_SECRET;
    delete process.env.PUBLIC_APP_URL;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describe('configured()', () => {
    it('returns true when INSTAGRAM_APP_ID + INSTAGRAM_APP_SECRET are set', () => {
      expect(adapter.configured()).toBe(true);
    });

    it('returns false when INSTAGRAM_APP_ID is missing', () => {
      delete process.env.INSTAGRAM_APP_ID;
      expect(adapter.configured()).toBe(false);
    });

    it('returns false when INSTAGRAM_APP_SECRET is missing', () => {
      delete process.env.INSTAGRAM_APP_SECRET;
      expect(adapter.configured()).toBe(false);
    });

    it('does NOT fall back to FACEBOOK_APP_* (must use IG-specific creds)', () => {
      delete process.env.INSTAGRAM_APP_ID;
      delete process.env.INSTAGRAM_APP_SECRET;
      process.env.FACEBOOK_APP_ID = 'fb-app-id';
      process.env.FACEBOOK_APP_SECRET = 'fb-app-secret';
      expect(adapter.configured()).toBe(false);
    });
  });

  describe('getAuthUrl()', () => {
    it('builds the Instagram Standalone authorize URL with correct params', () => {
      const url = adapter.getAuthUrl(
        { code_verifier: 'v', code_challenge: 'c', code_challenge_method: 'S256' },
        'state-abc-123',
        REDIRECT_URI_HTTPS,
      );
      expect(url).toContain('https://www.instagram.com/oauth/authorize');
      expect(url).not.toContain('api.instagram.com/oauth/authorize');
      expect(url).toContain('client_id=1782847289700445');
      expect(url).toContain('response_type=code');
      expect(url).toContain('state=state-abc-123');
      expect(url).toContain(
        'scope=instagram_business_basic%2Cinstagram_business_content_publish%2Cinstagram_business_manage_comments%2Cinstagram_business_manage_insights',
      );
      expect(url).toContain(
        `redirect_uri=${encodeURIComponent(REDIRECT_URI_HTTPS)}`,
      );
    });

    it('throws when INSTAGRAM_APP_ID is missing', () => {
      delete process.env.INSTAGRAM_APP_ID;
      expect(() =>
        adapter.getAuthUrl(
          { code_verifier: 'v', code_challenge: 'c', code_challenge_method: 'S256' },
          's',
          REDIRECT_URI_HTTPS,
        ),
      ).toThrow(/missing INSTAGRAM_APP_ID/);
    });

    it('throws when redirect URI is http:// (Instagram rejects non-HTTPS)', () => {
      expect(() =>
        adapter.getAuthUrl(
          { code_verifier: 'v', code_challenge: 'c', code_challenge_method: 'S256' },
          's',
          REDIRECT_URI_HTTP,
        ),
      ).toThrow(/HTTPS redirect URI/);
    });

    it('does NOT use facebook.com/dialog/oauth (regression check)', () => {
      const url = adapter.getAuthUrl(
        { code_verifier: 'v', code_challenge: 'c', code_challenge_method: 'S256' },
        's',
        REDIRECT_URI_HTTPS,
      );
      expect(url).not.toContain('facebook.com');
      expect(url).not.toContain('dialog/oauth');
    });
  });

  describe('exchangeCode()', () => {
    it('returns OAuthTokens with long-lived token when ig_exchange_token succeeds', async () => {
      const shortLived = mockResponse(200, {
        access_token: 'IGQVJ-short-lived-token',
        user_id: '17841405822304914',
        expires_in: 3600,
        token_type: 'bearer',
      });
      const longLived = mockResponse(200, {
        access_token: 'IGQVJ-long-lived-token',
        token_type: 'bearer',
        expires_in: 5184000,
      });
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(shortLived)
        .mockResolvedValueOnce(longLived);
      vi.stubGlobal('fetch', fetchMock);

      const tokens = await adapter.exchangeCode(
        'auth-code-xyz',
        { code_verifier: 'v', code_challenge: 'c', code_challenge_method: 'S256' },
        REDIRECT_URI_HTTPS,
      );

      expect(tokens.accessToken).toBe('IGQVJ-long-lived-token');
      expect(tokens.scopes).toEqual([
        'instagram_business_basic',
        'instagram_business_content_publish',
        'instagram_business_manage_comments',
        'instagram_business_manage_insights',
      ]);
      expect(tokens.expiresAt).toBeGreaterThan(Math.floor(Date.now() / 1000));

      // Verify the first fetch hit Instagram's token endpoint (not Facebook's)
      const firstCall = fetchMock.mock.calls[0];
      expect(firstCall[0]).toBe('https://api.instagram.com/oauth/access_token');
      expect(firstCall[1].method).toBe('POST');

      // Verify the second fetch hit Instagram's graph endpoint for ig_exchange_token
      const secondCallUrl = new URL(fetchMock.mock.calls[1][0] as string);
      expect(secondCallUrl.origin).toBe('https://graph.instagram.com');
      expect(secondCallUrl.searchParams.get('grant_type')).toBe('ig_exchange_token');
      expect(secondCallUrl.searchParams.get('access_token')).toBe(
        'IGQVJ-short-lived-token',
      );
    });

    it('falls back to short-lived token when long-lived exchange fails', async () => {
      const shortLived = mockResponse(200, {
        access_token: 'IGQVJ-short-lived-token',
        user_id: '17841405822304914',
        expires_in: 3600,
        token_type: 'bearer',
      });
      const longLivedError = mockResponse(400, {
        error: { message: 'Invalid token' },
      });
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(shortLived)
        .mockResolvedValueOnce(longLivedError);
      vi.stubGlobal('fetch', fetchMock);

      const tokens = await adapter.exchangeCode(
        'auth-code-xyz',
        { code_verifier: 'v', code_challenge: 'c', code_challenge_method: 'S256' },
        REDIRECT_URI_HTTPS,
      );

      expect(tokens.accessToken).toBe('IGQVJ-short-lived-token');
    });

    it('throws AUTH PublishError when Instagram returns no access_token', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
        mockResponse(200, { user_id: '123' }),
      ));

      await expect(
        adapter.exchangeCode(
          'auth-code-xyz',
          { code_verifier: 'v', code_challenge: 'c', code_challenge_method: 'S256' },
          REDIRECT_URI_HTTPS,
        ),
      ).rejects.toThrow(/no access_token/);
    });

    it('throws AUTH PublishError when Instagram returns no user_id', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
        mockResponse(200, { access_token: 'IGQVJ-token' }),
      ));

      await expect(
        adapter.exchangeCode(
          'auth-code-xyz',
          { code_verifier: 'v', code_challenge: 'c', code_challenge_method: 'S256' },
          REDIRECT_URI_HTTPS,
        ),
      ).rejects.toThrow(/no user_id/);
    });

    it('throws AUTH PublishError on non-200 response from token endpoint', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
        mockResponse(400, { error: { message: 'Bad code' } }),
      ));

      await expect(
        adapter.exchangeCode(
          'bad-code',
          { code_verifier: 'v', code_challenge: 'c', code_challenge_method: 'S256' },
          REDIRECT_URI_HTTPS,
        ),
      ).rejects.toThrow(/Instagram code exchange failed/);
    });

    it('throws when INSTAGRAM_APP_ID/SECRET are not configured', async () => {
      delete process.env.INSTAGRAM_APP_ID;
      delete process.env.INSTAGRAM_APP_SECRET;
      await expect(
        adapter.exchangeCode(
          'code',
          { code_verifier: 'v', code_challenge: 'c', code_challenge_method: 'S256' },
          REDIRECT_URI_HTTPS,
        ),
      ).rejects.toThrow(/not configured/);
    });
  });

  describe('getIdentity()', () => {
    it('returns PlatformIdentity with @username when profile is BUSINESS', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
        mockResponse(200, {
          id: '17841405822304914',
          username: 'neerajrawatdev',
          account_type: 'BUSINESS',
        }),
      ));

      const identity = await adapter.getIdentity({
        accessToken: 'IGQVJ-token',
        scopes: ['instagram_business_basic'],
      });

      expect(identity.id).toBe('17841405822304914');
      expect(identity.username).toBe('@neerajrawatdev');
    });

    it('returns PlatformIdentity with @username when profile is CREATOR', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
        mockResponse(200, {
          id: '17841405822304914',
          username: 'neerajrawatdev',
          account_type: 'CREATOR',
        }),
      ));

      const identity = await adapter.getIdentity({
        accessToken: 'IGQVJ-token',
      });

      expect(identity.id).toBe('17841405822304914');
      expect(identity.username).toBe('@neerajrawatdev');
    });

    it('throws VALIDATION PublishError when IG account is PERSONAL', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
        mockResponse(200, {
          id: '17841405822304914',
          username: 'someuser',
          account_type: 'PERSONAL',
        }),
      ));

      await expect(
        adapter.getIdentity({ accessToken: 'IGQVJ-token' }),
      ).rejects.toThrow(/PERSONAL/);
    });

    it('throws AUTH PublishError on 401 from /me', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
        mockResponse(401, { error: { message: 'Invalid token' } }),
      ));

      await expect(
        adapter.getIdentity({ accessToken: 'expired-token' }),
      ).rejects.toThrow(/invalid or expired/);
    });

    it('throws NETWORK PublishError on non-401 error from /me', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
        mockResponse(500, { error: { message: 'Server error' } }),
      ));

      await expect(
        adapter.getIdentity({ accessToken: 'IGQVJ-token' }),
      ).rejects.toThrow(/Instagram \/me failed/);
    });

    it('throws NETWORK PublishError when /me returns no id', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
        mockResponse(200, { username: 'someuser' }),
      ));

      await expect(
        adapter.getIdentity({ accessToken: 'IGQVJ-token' }),
      ).rejects.toThrow(/no id/);
    });

    it('uses graph.instagram.com endpoint (not graph.facebook.com)', async () => {
      const fetchMock = vi.fn().mockResolvedValue(
        mockResponse(200, {
          id: '17841405822304914',
          username: 'neerajrawatdev',
          account_type: 'BUSINESS',
        }),
      );
      vi.stubGlobal('fetch', fetchMock);

      await adapter.getIdentity({ accessToken: 'IGQVJ-token' });

      const url = fetchMock.mock.calls[0][0] as string;
      expect(url).toContain('https://graph.instagram.com/v21.0/me');
      expect(url).not.toContain('graph.facebook.com');
    });
  });

  describe('publish()', () => {
    it('creates a media container then publishes it (happy path)', async () => {
      const fetchMock = graphFetchMock({
        create: mockResponse(200, { id: 'container-1789' }),
        publish: mockResponse(200, { id: 'post-1790' }),
      });
      vi.stubGlobal('fetch', fetchMock);

      const result = await adapter.publish(
        {
          accessToken: 'IGQVJ-token',
          igUserId: '17841405822304914',
        },
        {
          title: 'My Project',
          body: 'Check out my new project demo!',
          hashtags: ['dev', 'project'],
          url: 'https://github.com/me/repo',
          options: { imageUrl: 'https://example.com/image.jpg' },
        },
      );

      expect(result.id).toBe('post-1790');
      expect(result.url).toBe('https://www.instagram.com/');

      // Verify create call
      const createCall = createCallOf(fetchMock);
      expect(createCall[0]).toBe(
        'https://graph.instagram.com/v21.0/17841405822304914/media',
      );
      expect(createCall[1].method).toBe('POST');
      const createBody = createCall[1].body as string;
      expect(createBody).toContain('image_url=');
      expect(createBody).toContain(
        encodeURIComponent('https://example.com/image.jpg'),
      );
      expect(createBody).toContain('access_token=IGQVJ-token');
      expect(createBody).toContain('caption=');

      // Verify publish call (after 3s wait)
      const publishCall = publishCallOf(fetchMock);
      expect(publishCall[0]).toBe(
        'https://graph.instagram.com/v21.0/17841405822304914/media_publish',
      );
      expect(publishCall[1].method).toBe('POST');
      const publishBody = publishCall[1].body as string;
      expect(publishBody).toContain('creation_id=container-1789');
      expect(publishBody).toContain('access_token=IGQVJ-token');
    });

    it('publishes to graph.instagram.com (NOT graph.facebook.com) — regression check', async () => {
      // Per Meta's docs: Instagram Login (standalone) tokens can ONLY be
      // parsed by graph.instagram.com. Using graph.facebook.com fails with
      // error 190: "Invalid OAuth access token - Cannot parse access token".
      // This test ensures we never regress back to graph.facebook.com.
      const fetchMock = graphFetchMock({
        create: mockResponse(200, { id: 'container-1' }),
        publish: mockResponse(200, { id: 'post-1' }),
      });
      vi.stubGlobal('fetch', fetchMock);

      await adapter.publish(
        { accessToken: 'IGQVJ-token', igUserId: '17841405822304914' },
        {
          title: 't',
          body: 'b',
          options: { imageUrl: 'https://example.com/image.jpg' },
        },
      );

      const createUrl = createCallOf(fetchMock)[0] as string;
      const publishUrl = publishCallOf(fetchMock)[0] as string;

      expect(createUrl).toContain('https://graph.instagram.com/v21.0/');
      expect(createUrl).not.toContain('graph.facebook.com');
      expect(publishUrl).toContain('https://graph.instagram.com/v21.0/');
      expect(publishUrl).not.toContain('graph.facebook.com');
    });

    it('throws AUTH PublishError when accessToken is missing', async () => {
      await expect(
        adapter.publish(
          { igUserId: '17841405822304914' },
          {
            title: 't',
            body: 'b',
            options: { imageUrl: 'https://example.com/image.jpg' },
          },
        ),
      ).rejects.toThrow(/access token missing/);
    });

    it('throws AUTH PublishError when IG user ID is missing from credentials', async () => {
      await expect(
        adapter.publish(
          { accessToken: 'IGQVJ-token' },
          {
            title: 't',
            body: 'b',
            options: { imageUrl: 'https://example.com/image.jpg' },
          },
        ),
      ).rejects.toThrow(/account ID missing/);
    });

    it('throws VALIDATION PublishError when no imageUrl is provided', async () => {
      await expect(
        adapter.publish(
          { accessToken: 'IGQVJ-token', igUserId: '17841405822304914' },
          { title: 't', body: 'b' },
        ),
      ).rejects.toThrow(/require media/);
    });

    it('throws VALIDATION PublishError when imageUrl is empty string', async () => {
      await expect(
        adapter.publish(
          { accessToken: 'IGQVJ-token', igUserId: '17841405822304914' },
          { title: 't', body: 'b', options: { imageUrl: '' } },
        ),
      ).rejects.toThrow(/require media/);
    });

    it('throws AUTH PublishError on 401 from /media create', async () => {
      vi.stubGlobal('fetch', graphFetchMock({
        create: mockResponse(401, { error: { message: 'Token expired' } }),
      }));

      await expect(
        adapter.publish(
          { accessToken: 'expired-token', igUserId: '17841405822304914' },
          {
            title: 't',
            body: 'b',
            options: { imageUrl: 'https://example.com/image.jpg' },
          },
        ),
      ).rejects.toThrow(/expired/);
    });

    it('throws AUTH PublishError on 403 from /media create (permissions)', async () => {
      vi.stubGlobal('fetch', graphFetchMock({
        create: mockResponse(403, { error: { message: 'Insufficient permissions' } }),
      }));

      await expect(
        adapter.publish(
          { accessToken: 'IGQVJ-token', igUserId: '17841405822304914' },
          {
            title: 't',
            body: 'b',
            options: { imageUrl: 'https://example.com/image.jpg' },
          },
        ),
      ).rejects.toThrow(/permission denied/);
    });

    it('throws NETWORK PublishError on 500 from /media create', async () => {
      vi.stubGlobal('fetch', graphFetchMock({
        create: mockResponse(500, { error: { message: 'Server error' } }),
      }));

      await expect(
        adapter.publish(
          { accessToken: 'IGQVJ-token', igUserId: '17841405822304914' },
          {
            title: 't',
            body: 'b',
            options: { imageUrl: 'https://example.com/image.jpg' },
          },
        ),
      ).rejects.toThrow(/Instagram \/media create failed/);
    });

    it('throws VALIDATION PublishError when /media returns error in body', async () => {
      vi.stubGlobal('fetch', graphFetchMock({
        create: mockResponse(200, {
          error: { message: 'Invalid image URL' },
        }),
      }));

      await expect(
        adapter.publish(
          { accessToken: 'IGQVJ-token', igUserId: '17841405822304914' },
          {
            title: 't',
            body: 'b',
            options: { imageUrl: 'https://example.com/bad.jpg' },
          },
        ),
      ).rejects.toThrow(/Instagram rejected media/);
    });

    it('throws NETWORK PublishError when /media returns no container id', async () => {
      vi.stubGlobal('fetch', graphFetchMock({
        create: mockResponse(200, {}),
      }));

      await expect(
        adapter.publish(
          { accessToken: 'IGQVJ-token', igUserId: '17841405822304914' },
          {
            title: 't',
            body: 'b',
            options: { imageUrl: 'https://example.com/image.jpg' },
          },
        ),
      ).rejects.toThrow(/no container id/);
    });

    it('throws VALIDATION PublishError when /media_publish rejects with 4xx (permanent)', async () => {
      // A 4xx from /media_publish is a content/parameter rejection (permanent) —
      // NOT a retryable NETWORK error. Misclassifying it as NETWORK caused the
      // worker to retry 3× then leave the target stuck in PUBLISHING.
      vi.stubGlobal('fetch', graphFetchMock({
        create: mockResponse(200, { id: 'container-1' }),
        publish: mockResponse(400, { error: { message: 'bad' } }),
      }));

      await expect(
        adapter.publish(
          { accessToken: 'IGQVJ-token', igUserId: '17841405822304914' },
          {
            title: 't',
            body: 'b',
            options: { imageUrl: 'https://example.com/image.jpg' },
          },
        ),
      ).rejects.toMatchObject({
        name: 'PublishError',
        errorClass: 'VALIDATION',
      });
    });

    it('throws NETWORK PublishError when /media_publish fails with 5xx (retryable)', async () => {
      vi.stubGlobal('fetch', graphFetchMock({
        create: mockResponse(200, { id: 'container-1' }),
        publish: mockResponse(500, 'upstream down'),
      }));

      await expect(
        adapter.publish(
          { accessToken: 'IGQVJ-token', igUserId: '17841405822304914' },
          {
            title: 't',
            body: 'b',
            options: { imageUrl: 'https://example.com/image.jpg' },
          },
        ),
      ).rejects.toMatchObject({
        name: 'PublishError',
        errorClass: 'NETWORK',
      });
    });

    it('uses userId field as fallback when igUserId is missing (backwards-compat)', async () => {
      const fetchMock = graphFetchMock({
        create: mockResponse(200, { id: 'container-1' }),
        publish: mockResponse(200, { id: 'post-1' }),
      });
      vi.stubGlobal('fetch', fetchMock);

      // saveOAuthConnection stores identity.id as both userId and memberId.
      // An older connection may only have userId/memberId, not igUserId.
      await adapter.publish(
        {
          accessToken: 'IGQVJ-token',
          userId: '17841405822304914', // no igUserId
        } as Record<string, unknown>,
        {
          title: 't',
          body: 'b',
          options: { imageUrl: 'https://example.com/image.jpg' },
        },
      );

      const createCall = createCallOf(fetchMock);
      expect(createCall[0]).toBe(
        'https://graph.instagram.com/v21.0/17841405822304914/media',
      );
    });

    it('uses memberId field as fallback when both igUserId and userId are missing', async () => {
      const fetchMock = graphFetchMock({
        create: mockResponse(200, { id: 'container-1' }),
        publish: mockResponse(200, { id: 'post-1' }),
      });
      vi.stubGlobal('fetch', fetchMock);

      await adapter.publish(
        {
          accessToken: 'IGQVJ-token',
          memberId: '17841405822304914',
        } as Record<string, unknown>,
        {
          title: 't',
          body: 'b',
          options: { imageUrl: 'https://example.com/image.jpg' },
        },
      );

      const createCall = createCallOf(fetchMock);
      expect(createCall[0]).toBe(
        'https://graph.instagram.com/v21.0/17841405822304914/media',
      );
    });

    it('builds caption with title, body, URL, and hashtags', async () => {
      const fetchMock = graphFetchMock({
        create: mockResponse(200, { id: 'container-1' }),
        publish: mockResponse(200, { id: 'post-1' }),
      });
      vi.stubGlobal('fetch', fetchMock);

      await adapter.publish(
        { accessToken: 'IGQVJ-token', igUserId: '17841405822304914' },
        {
          title: 'My Title',
          body: 'My body text',
          url: 'https://github.com/me/repo',
          hashtags: ['dev', 'node', 'typescript'],
          options: { imageUrl: 'https://example.com/image.jpg' },
        },
      );

      // Parse the URL-encoded body to extract the caption field properly.
      // URLSearchParams correctly handles + → space and %XX decoding.
      const createBody = new URLSearchParams(
        createCallOf(fetchMock)[1].body as string,
      );
      const caption = createBody.get('caption') || '';
      expect(caption).toContain('My Title');
      expect(caption).toContain('My body text');
      expect(caption).toContain('https://github.com/me/repo');
      expect(caption).toContain('#dev #node #typescript');
    });
  });

  describe('publish() — media URL policy (localhost rejection + PUBLIC_APP_URL resolution)', () => {
    it('REJECTS absolute localhost URLs (Meta cannot fetch them) even when PUBLIC_APP_URL is set', async () => {
      process.env.PUBLIC_APP_URL = 'https://test-tunnel.example.com';
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);

      // Behavior since the S3 fix (648b08e): absolute http://localhost URLs are
      // never rewritten — only RELATIVE /uploads URLs resolve against
      // PUBLIC_APP_URL. These tests previously asserted the old rewrite
      // behavior and had gone stale.
      await expect(
        adapter.publish(
          { accessToken: 'IGQVJ-token', igUserId: '17841405822304914' },
          {
            title: 't',
            body: 'b',
            options: { imageUrl: 'http://localhost:3000/uploads/abc-123.jpg' },
          },
        ),
      ).rejects.toThrow(/not publicly reachable/);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('REJECTS absolute 127.0.0.1 URLs the same way', async () => {
      process.env.PUBLIC_APP_URL = 'https://test-tunnel.example.com';
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);

      await expect(
        adapter.publish(
          { accessToken: 'IGQVJ-token', igUserId: '17841405822304914' },
          {
            title: 't',
            body: 'b',
            options: { imageUrl: 'http://127.0.0.1:3000/uploads/xyz.jpg' },
          },
        ),
      ).rejects.toThrow(/not publicly reachable/);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('does NOT rewrite non-localhost URLs (passes through unchanged)', async () => {
      process.env.PUBLIC_APP_URL = 'https://test-tunnel.ngrok-free.app';
      const fetchMock = graphFetchMock({
        create: mockResponse(200, { id: 'container-1' }),
        publish: mockResponse(200, { id: 'post-1' }),
      });
      vi.stubGlobal('fetch', fetchMock);

      const externalUrl = 'https://images.unsplash.com/photo-12345?w=1080';
      await adapter.publish(
        { accessToken: 'IGQVJ-token', igUserId: '17841405822304914' },
        {
          title: 't',
          body: 'b',
          options: { imageUrl: externalUrl },
        },
      );

      const createBody = new URLSearchParams(
        createCallOf(fetchMock)[1].body as string,
      );
      const imageUrlSent = createBody.get('image_url');
      expect(imageUrlSent).toBe(externalUrl);
    });

    it('throws VALIDATION PublishError when localhost URL + no PUBLIC_APP_URL', async () => {
      delete process.env.PUBLIC_APP_URL;

      await expect(
        adapter.publish(
          { accessToken: 'IGQVJ-token', igUserId: '17841405822304914' },
          {
            title: 't',
            body: 'b',
            options: { imageUrl: 'http://localhost:3000/uploads/abc.jpg' },
          },
        ),
      ).rejects.toThrow(/PUBLIC_APP_URL/);
    });

    it('preserves query string when resolving a RELATIVE /uploads URL against PUBLIC_APP_URL', async () => {
      process.env.PUBLIC_APP_URL = 'https://test-tunnel.example.com';
      const fetchMock = graphFetchMock({
        create: mockResponse(200, { id: 'container-1' }),
        publish: mockResponse(200, { id: 'post-1' }),
      });
      vi.stubGlobal('fetch', fetchMock);

      await adapter.publish(
        { accessToken: 'IGQVJ-token', igUserId: '17841405822304914' },
        {
          title: 't',
          body: 'b',
          options: { imageUrl: '/uploads/img.jpg?v=2&size=large' },
        },
      );

      const createBody = new URLSearchParams(
        createCallOf(fetchMock)[1].body as string,
      );
      const imageUrlSent = createBody.get('image_url');
      expect(imageUrlSent).toBe(
        'https://test-tunnel.example.com/uploads/img.jpg?v=2&size=large',
      );
    });
  });

  describe('rewriteLocalhostUrlForMeta() — unit tests', () => {
    const originalEnv = { ...process.env };

    afterEach(() => {
      process.env = { ...originalEnv };
    });

    it('returns non-localhost URLs unchanged', () => {
      expect(rewriteLocalhostUrlForMeta('https://example.com/image.jpg'))
        .toBe('https://example.com/image.jpg');
    });

    it('returns ngrok URLs unchanged', () => {
      expect(rewriteLocalhostUrlForMeta('https://abc.ngrok-free.app/uploads/x.jpg'))
        .toBe('https://abc.ngrok-free.app/uploads/x.jpg');
    });

    it('rewrites localhost URL to PUBLIC_APP_URL', () => {
      process.env.PUBLIC_APP_URL = 'https://tunnel.ngrok-free.app';
      expect(rewriteLocalhostUrlForMeta('http://localhost:3000/uploads/abc.jpg'))
        .toBe('https://tunnel.ngrok-free.app/uploads/abc.jpg');
    });

    it('rewrites 127.0.0.1 URL to PUBLIC_APP_URL', () => {
      process.env.PUBLIC_APP_URL = 'https://tunnel.ngrok-free.app';
      expect(rewriteLocalhostUrlForMeta('http://127.0.0.1:3000/uploads/abc.jpg'))
        .toBe('https://tunnel.ngrok-free.app/uploads/abc.jpg');
    });

    it('preserves path + query string when rewriting', () => {
      process.env.PUBLIC_APP_URL = 'https://tunnel.ngrok-free.app';
      expect(rewriteLocalhostUrlForMeta('http://localhost:3000/x/y.jpg?a=1&b=2'))
        .toBe('https://tunnel.ngrok-free.app/x/y.jpg?a=1&b=2');
    });

    it('throws PublishError when localhost URL + no PUBLIC_APP_URL', () => {
      delete process.env.PUBLIC_APP_URL;
      expect(() => rewriteLocalhostUrlForMeta('http://localhost:3000/uploads/x.jpg'))
        .toThrow(/PUBLIC_APP_URL/);
    });

    it('throws PublishError when URL is unparseable', () => {
      process.env.PUBLIC_APP_URL = 'https://tunnel.ngrok-free.app';
      // Pass a non-URL string with "localhost" in it to trigger the parse error path
      expect(() => rewriteLocalhostUrlForMeta('localhost-not-a-url')).toThrow();
    });
  });

  describe('postflare alignment', () => {
    it('exchangeCode strips the "#_" fragment Instagram appends to the code', async () => {
      const shortLived = mockResponse(200, {
        access_token: 'IGQVJ-short',
        user_id: '17841405822304914',
        expires_in: 3600,
      });
      const longLived = mockResponse(200, {
        access_token: 'IGQVJ-long',
        expires_in: 5184000,
      });
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(shortLived)
        .mockResolvedValueOnce(longLived);
      vi.stubGlobal('fetch', fetchMock);

      await adapter.exchangeCode(
        'AUTHCODE#_',
        { code_verifier: 'v', code_challenge: 'c', code_challenge_method: 'S256' },
        REDIRECT_URI_HTTPS,
      );

      const body = new URLSearchParams(fetchMock.mock.calls[0][1].body as string);
      expect(body.get('code')).toBe('AUTHCODE'); // #_ stripped
    });

    it('exchangeCode handles the newer wrapped { data: [{access_token, user_id}] } response', async () => {
      const shortLived = mockResponse(200, {
        data: [
          {
            access_token: 'IGQVJ-wrapped-short',
            user_id: '17841405822304914',
            expires_in: 3600,
          },
        ],
      });
      const longLived = mockResponse(200, {
        access_token: 'IGQVJ-wrapped-long',
        expires_in: 5184000,
      });
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(shortLived)
        .mockResolvedValueOnce(longLived);
      vi.stubGlobal('fetch', fetchMock);

      const tokens = await adapter.exchangeCode(
        'auth-code',
        { code_verifier: 'v', code_challenge: 'c', code_challenge_method: 'S256' },
        REDIRECT_URI_HTTPS,
      );

      expect(tokens.accessToken).toBe('IGQVJ-wrapped-long');
    });

    it('getIdentity prefers user_id over id (publish-endpoint id)', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
        mockResponse(200, {
          id: 'app-scoped-id-999',
          user_id: '17841405822304914',
          username: 'neerajrawatdev',
          account_type: 'BUSINESS',
        }),
      ));

      const identity = await adapter.getIdentity({ accessToken: 'IGQVJ-token' });

      // user_id is the IG account id used by /media publish endpoints.
      expect(identity.id).toBe('17841405822304914');
      expect(identity.id).not.toBe('app-scoped-id-999');
    });

    it('refresh() exchanges a long-lived token for a fresh 60-day token via graph.instagram.com', async () => {
      const refreshed = mockResponse(200, {
        access_token: 'IGQVJ-refreshed-token',
        token_type: 'bearer',
        expires_in: 5184000,
      });
      const fetchMock = vi.fn().mockResolvedValueOnce(refreshed);
      vi.stubGlobal('fetch', fetchMock);

      const tokens = await adapter.refresh({
        accessToken: 'IGQVJ-old-token',
        scopes: ['instagram_business_basic'],
      });

      expect(tokens.accessToken).toBe('IGQVJ-refreshed-token');
      expect(tokens.expiresAt).toBeGreaterThan(Math.floor(Date.now() / 1000));

      const url = new URL(fetchMock.mock.calls[0][0] as string);
      expect(url.origin).toBe('https://graph.instagram.com');
      expect(url.pathname).toBe('/refresh_access_token');
      expect(url.searchParams.get('grant_type')).toBe('ig_refresh_token');
      expect(url.searchParams.get('access_token')).toBe('IGQVJ-old-token');
    });

    it('refresh() throws AUTH on 401 (token past refresh window)', async () => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
        mockResponse(401, { error: { message: 'expired' } }),
      ));
      await expect(
        adapter.refresh({ accessToken: 'IGQVJ-old-token' }),
      ).rejects.toThrow(/past refresh window/);
    });

    it('refresh() throws AUTH when no access token is present', async () => {
      await expect(
        adapter.refresh({ accessToken: '' }),
      ).rejects.toThrow(/no access token/);
    });
  });
});
