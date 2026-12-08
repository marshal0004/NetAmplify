// /home/z/my-project/NetAmplify/libraries/nestjs-libraries/src/platforms/x/x-cookie.adapter.test.ts
// Vitest unit tests for XCookieAdapter.
//
// Per docs/09-TESTING-STRATEGY.md Rule #1: "Mock at the HTTP boundary only."
//
// The adapter uses Playwright to drive a real headless Chromium. We cannot
// launch a real browser in CI, so we mock the `playwright` module with a
// fully scripted fake page that exercises every code path: success via toast
// + profile verify, success via CreateTweet 200-with-rest_id, silent
// rejection, CreateTweet 200-with-errors, duplicate toast, missing creds,
// empty body, >280 chars.
//
// The fake page implements exactly the Playwright surface the adapter calls
// (goto, waitForTimeout, waitForSelector, waitForFunction, $, evaluate,
// keyboard.type, keyboard.press, on('request'/'response'), screenshot). The
// key trick: `page.evaluate(fn, ...args)` is implemented by ACTUALLY RUNNING
// `fn` against a tiny in-test DOM stub built from the test config, so the
// adapter's real evaluate logic runs unchanged — no fragile source-string
// matching.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { XCookieAdapter, type XCookieCredentials } from './x-cookie.adapter';
import { PublishError } from '../adapter.interface';

const VALID_AUTH_TOKEN = 'a'.repeat(40);
const VALID_CT0 = 'b'.repeat(160);
const VALID_CREDS: XCookieCredentials = {
  authToken: VALID_AUTH_TOKEN,
  ct0: VALID_CT0,
};

// ---------------------------------------------------------------------------
// Minimal DOM stub. Just enough surface for the adapter's evaluate() and
// waitForFunction() callbacks to run unchanged.
// ---------------------------------------------------------------------------

interface FakeNode {
  textContent: string;
  naturalWidth?: number;
  readyState?: number;
  disabled?: boolean;
  href?: string;
  children: FakeNode[];
  parent?: FakeNode;
  querySelector?: (sel: string) => FakeNode | null;
}

function makeNode(opts: Partial<FakeNode> = {}): FakeNode {
  const node: FakeNode = { textContent: '', children: [], ...opts };
  // Default querySelector searches the node's children for a matching link.
  node.querySelector = (sel: string): FakeNode | null => {
    if (sel.includes('a[href*="/status/"]')) {
      for (const child of node.children) {
        if (child.href && child.href.includes('/status/')) return child;
      }
    }
    return null;
  };
  return node;
}

interface FakePageConfig {
  composeUrl?: string;
  editorText?: string;
  postButtonEnabled?: boolean;
  attachmentLoaded?: boolean;
  toastText?: string;
  permalinkUrl?: string;
  createTweetStatus?: number | null;
  createTweetBody?: string | null;
  profileFirstArticleText?: string;
  bodyTail?: string;
  duplicateToast?: boolean;
  swallowClick?: boolean;
}

function buildFakeDom(
  cfg: FakePageConfig,
  currentUrlRef: { url: string },
  isSubmitRegistered: () => boolean = () => false,
) {
  // Editor element.
  const editorEl = makeNode({ textContent: cfg.editorText ?? 'Hello world' });
  // Post button. The `disabled` flag is dynamic: it is true when the test
  // config disables it, OR when a submit has registered (v3 _submitTweet
  // treats a disabled Post button as the fast submit-registered signal).
  const postBtn = makeNode({
    textContent: '',
    disabled: !cfg.postButtonEnabled,
  });
  Object.defineProperty(postBtn, 'disabled', {
    get: () => !cfg.postButtonEnabled || isSubmitRegistered(),
    configurable: true,
  });
  // Attachment preview.
  const attachmentImg = cfg.attachmentLoaded
    ? makeNode({ textContent: '', naturalWidth: 100 })
    : makeNode({ textContent: '' });
  const attachmentVideo = makeNode({ textContent: '', readyState: cfg.attachmentLoaded ? 4 : 0 });
  const attachmentsContainer = makeNode({ textContent: '' });

  // Profile article (visible only when URL is a profile page).
  const profileArticle = makeNode({ textContent: cfg.profileFirstArticleText || '' });
  const profilePermalinkLink = makeNode({
    textContent: '',
    href: cfg.permalinkUrl || '',
  });
  // Link the permalink into the article so querySelector('a[href*="/status/"]')
  // inside the article finds it.
  profileArticle.children.push(profilePermalinkLink);
  profilePermalinkLink.parent = profileArticle;

  // Body innerText.
  const bodyParts: string[] = [];
  if (cfg.toastText) bodyParts.push(cfg.toastText);
  if (cfg.duplicateToast) bodyParts.push('Whoops! You already said that.');
  if (cfg.bodyTail) bodyParts.push(cfg.bodyTail);
  const bodyInnerText = bodyParts.join('\n');

  // querySelector implementation.
  function querySelector(sel: string): FakeNode | null {
    const s = sel.trim();
    if (s.includes('tweetTextarea_0') || s.includes('textbox')) return editorEl;
    if (s.includes('tweetButton') || s.includes('data-testid="tweetButton"]')) return postBtn;
    if (s.includes('tweetPhoto') || (s.includes('attachments') && s.includes('img'))) {
      return cfg.attachmentLoaded ? attachmentImg : null;
    }
    if (s.includes('video')) return attachmentVideo;
    if (s.includes('a[href*="/status/"]')) {
      // Only meaningful inside an article — return the profile permalink if
      // we are on a profile page.
      if (currentUrlRef.url.includes('/status/') || !currentUrlRef.url.includes('compose')) {
        return profilePermalinkLink.href ? profilePermalinkLink : null;
      }
      return null;
    }
    return null;
  }

  function querySelectorAll(sel: string): FakeNode[] {
    const s = sel.trim();
    if (s.includes('attachments')) {
      return cfg.attachmentLoaded ? [attachmentsContainer] : [];
    }
    if (s.includes('role="alert"') || s.includes('[role="alert"]')) {
      return [];
    }
    if (s.includes('article')) {
      // Articles visible on profile pages or /home (not compose).
      if (currentUrlRef.url.includes('/compose/post')) return [];
      return cfg.profileFirstArticleText ? [profileArticle] : [];
    }
    return [];
  }

  const fakeDocument = {
    querySelector,
    querySelectorAll,
    body: { innerText: bodyInnerText },
  };
  const fakeWindow = {
    get location() {
      return { get href() { return currentUrlRef.url; } };
    },
  };
  return { fakeDocument, fakeWindow, editorEl, postBtn };
}

function buildFakePage(cfg: FakePageConfig) {
  const currentUrlRef = { url: cfg.composeUrl || 'https://x.com/compose/post' };
  let editorText = cfg.editorText ?? 'Hello world';
  // v3 _submitTweet treats a disabled Post button as the fast submit-registered
  // signal. This flag flips true once a submit registers (Ctrl+Enter or click),
  // so the adapter's button-disabled evaluate returns true — unless swallowClick
  // is set (the explicit "submit did not register" case).
  let submitRegistered = false;
  function registerSubmit() {
    if (cfg.swallowClick) return; // explicit "submit did not register" case
    submitRegistered = true;
  }

  let pendingResponse: { url: string; status: number; body: string } | null = null;
  if (cfg.createTweetStatus != null) {
    pendingResponse = {
      url: 'https://api.x.com/graphql/abc/CreateTweet',
      status: cfg.createTweetStatus,
      body: cfg.createTweetBody || '',
    };
  }

  let requestListener: ((req: any) => void) | null = null;
  let responseListener: ((resp: any) => void) | null = null;

  // Build the DOM once; we mutate editorText + currentUrlRef.url at runtime
  // and the DOM reads them via closures.
  const dom = buildFakeDom(cfg, currentUrlRef, () => submitRegistered);

  // Helper: re-bind the DOM so editorEl.textContent reflects the live
  // editorText variable. (We rebuild a fresh DOM each evaluate so the editor
  // node picks up the current editorText.)
  function freshDom() {
    const d = buildFakeDom(cfg, currentUrlRef, () => submitRegistered);
    // Override the editor node's textContent getter to return the live value.
    Object.defineProperty(d.editorEl, 'textContent', {
      get: () => editorText,
      configurable: true,
    });
    return d;
  }

  const page: any = {
    goto: vi.fn(async (url: string) => {
      if (!url.includes('compose')) {
        currentUrlRef.url = url;
      }
    }),
    url: () => currentUrlRef.url,
    waitForTimeout: vi.fn(async (_ms: number) => {
      if (submitRegistered) {
        if (pendingResponse && responseListener) {
          responseListener({
            url: () => pendingResponse!.url,
            status: () => pendingResponse!.status,
            text: async () => pendingResponse!.body,
          });
          pendingResponse = null;
        }
        if (cfg.permalinkUrl) {
          currentUrlRef.url = cfg.permalinkUrl;
        }
        if (!cfg.swallowClick && !cfg.duplicateToast) {
          editorText = '';
        }
      }
    }),
    waitForSelector: vi.fn(async () => {}),
    $: vi.fn(async (selector: string) => {
      if (selector.includes('tweetTextarea') || selector.includes('textbox')) {
        return { click: async () => {} };
      }
      if (selector.includes('tweetButton')) {
        return {
          isDisabled: async () => !cfg.postButtonEnabled,
          click: async () => {
            registerSubmit();
            if (cfg.swallowClick) {
              editorText = cfg.editorText ?? 'Hello world';
            }
          },
        };
      }
      if (selector.includes('file')) {
        return { setInputFiles: async () => {} };
      }
      return null;
    }),
    evaluate: vi.fn(async (fn: any, ...args: any[]) => {
      if (typeof fn !== 'function') return undefined;
      const d = freshDom();
      // Build a sandbox that maps `document` + `window` to our stubs. The
      // adapter's evaluate functions reference `document`/`window` as bare
      // identifiers from their closure — we cannot rebind those. So instead
      // we call the function with our stubs as if it took them as params:
      // we re-evaluate the function source against a context object.
      // Simplest reliable approach: use `new Function` to re-declare
      // document/window as locals bound to our stubs.
      try {
        const wrapped = new Function(
          'document',
          'window',
          'args',
          `"use strict"; return (${fn.toString()})(...args);`,
        );
        return wrapped(d.fakeDocument, d.fakeWindow, args);
      } catch (e) {
        // If the function body uses syntax `new Function` cannot parse (e.g.
        // TS-only types already stripped by vitest), fall back to calling
        // the function directly — most adapter evaluates are plain JS.
        try {
          return fn(...args);
        } catch {
          throw e;
        }
      }
    }),
    waitForFunction: vi.fn(async (fn: any, argOrOpts: any, _maybeOpts?: any) => {
      const d = freshDom();
      // The adapter calls waitForFunction(fn, arg, opts) — arg is the value
      // passed into the callback. When the second positional is the opts
      // object (no arg), arg is undefined. Detect opts by the `timeout` key.
      const isOpts = typeof argOrOpts === 'object' && argOrOpts !== null && 'timeout' in argOrOpts;
      const arg = isOpts ? undefined : argOrOpts;
      const src = fn.toString();
      // Click gate.
      if (src.includes('tweetButton') && src.includes('disabled')) {
        if (cfg.postButtonEnabled) return true;
        throw new Error('timeout');
      }
      // Upload gate.
      if (src.includes('naturalWidth')) {
        if (cfg.attachmentLoaded) return true;
        throw new Error('timeout');
      }
      // Profile verify.
      if (src.includes('article')) {
        try {
          const wrapped = new Function(
            'document',
            'window',
            'arg',
            `"use strict"; return (${fn.toString()})(arg);`,
          );
          const r = wrapped(d.fakeDocument, d.fakeWindow, arg);
          if (r) return r;
          throw new Error('timeout');
        } catch {
          try {
            const r = fn(arg);
            if (r) return r;
          } catch { /* fall through */ }
          throw new Error('timeout');
        }
      }
      return true;
    }),
    keyboard: {
      type: vi.fn(async () => {}),
      press: vi.fn(async (key: string) => {
        // v3 _submitTweet presses Control+Enter on the editor as the primary
        // submit. Register it the same way a Post-button click would.
        if (key && /enter/i.test(key)) {
          registerSubmit();
        }
      }),
    },
    on: vi.fn((event: string, listener: (e: any) => void) => {
      if (event === 'request') requestListener = listener;
      if (event === 'response') responseListener = listener;
    }),
    screenshot: vi.fn(async () => {}),
  };

  const context: any = {
    addInitScript: vi.fn(async () => {}),
    addCookies: vi.fn(async () => {}),
    newPage: vi.fn(async () => page),
  };
  const browser: any = {
    newContext: vi.fn(async () => context),
    close: vi.fn(async () => {}),
  };
  const chromium: any = {
    launch: vi.fn(async () => browser),
  };
  return { chromium, page, browser, context };
}

vi.mock('./chromium-binary', () => ({
  ensureChromiumAvailable: () => '/fake/chrome',
  findChromiumBinary: () => '/fake/chrome',
}));

describe('XCookieAdapter', () => {
  let adapter: XCookieAdapter;

  beforeEach(() => {
    adapter = new XCookieAdapter();
  });

  afterEach(() => {
    vi.doUnmock('playwright');
    vi.restoreAllMocks();
  });

  function mockPlaywright(cfg: FakePageConfig) {
    const fake = buildFakePage(cfg);
    vi.doMock('playwright', () => ({ default: fake.chromium, chromium: fake.chromium }));
    return fake;
  }

  describe('metadata', () => {
    it('has platform=TWITTER_COOKIE, kind=SIMPLE', () => {
      expect(adapter.platform).toBe('TWITTER_COOKIE');
      expect(adapter.kind).toBe('SIMPLE');
      expect(adapter.name).toContain('X');
    });

    it('configured() returns true (no env vars needed)', () => {
      expect(adapter.configured()).toBe(true);
    });
  });

  describe('validateCredentials()', () => {
    it('returns a synthetic identity on valid cookies (no API call)', async () => {
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);
      const result = await adapter.validateCredentials({
        authToken: VALID_AUTH_TOKEN,
        ct0: VALID_CT0,
      });
      expect(result.identity.id).toBe(VALID_AUTH_TOKEN.substring(0, 16));
      expect(result.credentials.authToken).toBe(VALID_AUTH_TOKEN);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('throws PublishError(VALIDATION) when authToken missing', async () => {
      await expect(
        adapter.validateCredentials({ ct0: VALID_CT0 }),
      ).rejects.toThrow(PublishError);
    });

    it('throws PublishError(VALIDATION) when ct0 is not 32-char hex', async () => {
      await expect(
        adapter.validateCredentials({ authToken: VALID_AUTH_TOKEN, ct0: 'short' }),
      ).rejects.toThrow(PublishError);
    });
  });

  describe('publish() — pre-Playwright validation guards', () => {
    it('throws PublishError(VALIDATION) when text exceeds 280 chars', async () => {
      const longText = 'x'.repeat(281);
      await expect(
        adapter.publish(VALID_CREDS, { body: longText }),
      ).rejects.toThrow(PublishError);
    });

    it('throws PublishError(VALIDATION) when body is empty', async () => {
      await expect(
        adapter.publish(VALID_CREDS, { body: '' }),
      ).rejects.toThrow(PublishError);
    });

    it('throws PublishError(AUTH) when credentials missing', async () => {
      await expect(
        adapter.publish({}, { body: 'Hello' }),
      ).rejects.toThrow(PublishError);
    });
  });

  describe('publish() — Playwright success paths', () => {
    it('succeeds when the success toast fires + the tweet is verified on the profile', async () => {
      mockPlaywright({
        editorText: 'Hello world',
        postButtonEnabled: true,
        toastText: 'Your post was sent',
        permalinkUrl: 'https://x.com/me/status/9999',
        profileFirstArticleText: 'Hello world',
      });
      const result = await adapter.publish(VALID_CREDS, { body: 'Hello world' });
      expect(result.id).toBe('9999');
      expect(result.url).toContain('/status/9999');
    });

    it('succeeds when the CreateTweet API returns 200 with rest_id + no errors', async () => {
      const body = JSON.stringify({
        data: {
          create_tweet: {
            tweet_results: {
              result: {
                rest_id: '1234567890123',
                core: { user_results: { result: { legacy: { screen_name: 'me' } } } },
              },
            },
          },
        },
      });
      mockPlaywright({
        editorText: 'Hello world',
        postButtonEnabled: true,
        createTweetStatus: 200,
        createTweetBody: body,
        profileFirstArticleText: 'Hello world',
      });
      const result = await adapter.publish(VALID_CREDS, { body: 'Hello world' });
      expect(result.id).toBe('1234567890123');
      expect(result.url).toBe('https://x.com/me/status/1234567890123');
    });

    // v4 Bug B regression test: when X's CreateTweet API accepts the tweet and
    // returns a permalink, that response is AUTHORITATIVE — the tweet is
    // posted. Profile verification must be SKIPPED on this path. Before v4,
    // a profile-verify false-negative (the article textContent starts with
    // the author name, not the tweet body) marked a SUCCESSFUL post as a
    // failure, causing a retry that posted the tweet AGAIN (duplicate).
    // This test simulates the exact scenario: API returns a permalink, but
    // the profile page has NO matching article (profileFirstArticleText is
    // empty / mismatched). The publish MUST still succeed.
    it('v4: API-accepted-with-permalink succeeds even when profile verification would fail (no duplicate-post trap)', async () => {
      const body = JSON.stringify({
        data: {
          create_tweet: {
            tweet_results: {
              result: {
                rest_id: '2095926963194253312',
                core: { user_results: { result: { legacy: { screen_name: 'neerajrawatdev' } } } },
              },
            },
          },
        },
      });
      mockPlaywright({
        editorText: 'Hello world this is my tweet',
        postButtonEnabled: true,
        createTweetStatus: 200,
        createTweetBody: body,
        // Intentionally NO profileFirstArticleText — simulate the profile
        // page not rendering the tweet (the false-negative case). Before v4
        // this would throw "could not be verified on the profile".
        profileFirstArticleText: '',
      });
      const result = await adapter.publish(VALID_CREDS, { body: 'Hello world this is my tweet' });
      expect(result.id).toBe('2095926963194253312');
      expect(result.url).toBe('https://x.com/neerajrawatdev/status/2095926963194253312');
    });

    it('applies a dedupe suffix on retry (attempt ≥ 1) and still succeeds', async () => {
      const fake = mockPlaywright({
        editorText: 'Hello world',
        postButtonEnabled: true,
        toastText: 'Your post was sent',
        permalinkUrl: 'https://x.com/me/status/8888',
        profileFirstArticleText: 'Hello world',
      });
      const result = await adapter.publish(
        VALID_CREDS,
        { body: 'Hello world', options: { __xAttempt: 1 } },
      );
      expect(result.id).toBe('8888');
      const typeArg = fake.page.keyboard.type.mock.calls[0]?.[0] as string;
      expect(typeArg).toContain('\u200b');
    });
  });

  describe('publish() — Playwright failure paths', () => {
    it('throws NETWORK when X never sends the CreateTweet request within the submit window (swallowed click)', async () => {
      // swallowClick keeps the editor text + stays on /compose/post, AND no
      // CreateTweet response is configured. The new adapter waits up to 30s
      // for the CreateTweet request, then throws a precise NETWORK error.
      // (The fake page's waitForTimeout resolves instantly, so the 30s wall
      // clock is not actually elapsed in the test — the loop iterates 30x
      // then throws.)
      mockPlaywright({
        editorText: 'Hello world',
        postButtonEnabled: true,
        swallowClick: true,
      });
      await expect(
        adapter.publish(VALID_CREDS, { body: 'Hello world' }),
      ).rejects.toThrow(/did not send the CreateTweet request|did not confirm/i);
    });

    it('throws NETWORK when CreateTweet returns 200 with an errors array (no false success)', async () => {
      const body = JSON.stringify({
        errors: [{ message: 'You are not allowed to create a Tweet', code: 226 }],
      });
      mockPlaywright({
        editorText: 'Hello world',
        postButtonEnabled: true,
        createTweetStatus: 200,
        createTweetBody: body,
        // NOTE: swallowClick is intentionally NOT set. A CreateTweet response
        // existing means the submit reached X (X received and rejected it),
        // so the submit must register for the response listener to fire.
      });
      await expect(
        adapter.publish(VALID_CREDS, { body: 'Hello world' }),
      ).rejects.toThrow(/rejected the tweet/i);
    });

    it('throws VALIDATION when X shows the duplicate toast ("already said that")', async () => {
      mockPlaywright({
        editorText: 'Hello world',
        postButtonEnabled: true,
        duplicateToast: true,
        swallowClick: true,
      });
      await expect(
        adapter.publish(VALID_CREDS, { body: 'Hello world' }),
      ).rejects.toThrow(/duplicate/i);
    });

    it('throws NETWORK when the toast fires but the tweet is NOT on the profile (no false success)', async () => {
      mockPlaywright({
        editorText: 'Hello world',
        postButtonEnabled: true,
        toastText: 'Your post was sent',
        profileFirstArticleText: 'something completely different',
      });
      await expect(
        adapter.publish(VALID_CREDS, { body: 'Hello world' }),
      ).rejects.toThrow(/could not be verified/i);
    });

    it('throws AUTH when X redirects the compose page to /login (expired cookies)', async () => {
      mockPlaywright({
        composeUrl: 'https://x.com/i/flow/login',
        editorText: '',
        postButtonEnabled: false,
      });
      await expect(
        adapter.publish(VALID_CREDS, { body: 'Hello world' }),
      ).rejects.toThrow(PublishError);
    });
  });
});
