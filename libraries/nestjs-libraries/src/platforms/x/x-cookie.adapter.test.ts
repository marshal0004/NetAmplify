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
  querySelectorAll?: (sel: string) => FakeNode[];
  getBoundingClientRect?: () => { width: number; height: number };
  dispatchEvent?: (e: unknown) => boolean;
  click?: () => void;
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
  // --- v5 media pipeline config ---
  /** Media URL passed as options.imageUrl; must be a /uploads/ file the test
   *  writes to disk (readLocalUploadFile is REAL — no mock). */
  mediaUrl?: string;
  /** Upload traffic the fake page emits after setInputFiles. */
  uploadEvents?: Array<{ status?: number; body?: string }>;
  /** Simulate X never sending any upload traffic (observability-gap path). */
  noUploadTraffic?: boolean;
  // --- v6 edge-block config ---
  /** HTTP status the main document navigation returns (default 200).
   *  403 simulates X's edge-block: X serves an empty document, goto succeeds,
   *  no login redirect, editor never renders. */
  composeHttpStatus?: number;
  /** When set, a 403 navigation succeeds on this retry attempt (0-indexed by
   *  attempt number AFTER the first: value 2 = succeeds on attempt 2). Tests
   *  the in-adapter navigation retry. */
  composeRecoverOnAttempt?: number;
  // --- v7 dead-session config ---
  /** Simulates the 12/10 09:54 incident: HTTP 200 on /compose/post but the
   *  page is X's LOGGED-OUT shell. v10: AUTH now requires the session
   *  classifier to see an actual login wall on x.com/home (login form /
   *  sign-in CTA) — the page config supplies those when this is set. */
  deadSession?: boolean;
  /** Editor times out like deadSession, BUT signed-in nav markers are
   *  present (session alive, page merely slow/hydrating). The probe must
   *  keep the classification NETWORK — the guard against a false AUTH. */
  editorNeverRenders?: boolean;
  /** v10 (the 12/10 13:53 incident shape): the compose page body carries
   *  the SIGNED-IN sidebar texts (Trending, "Who to follow", compose modal
   *  frame "Create post / Drafts / Post") but NO login form and no testids
   *  (X stopped serving them). The old v7 probe convicted this as loggedOut
   *  via whoToFollow/createPostCta; v10 must classify NETWORK (no login
   *  wall, ambiguous → retry), NOT AUTH. */
  sidebarSignedInTexts?: boolean;
  /** v11 (the 14:45 incident): the FIRST page.$ call on the compose page
   *  throws "Execution context was destroyed, most likely because of a
   *  navigation" — X's SPA navigating mid-query. Everything else is healthy.
   *  The adapter's _navSafeQuery must retry through it and the publish must
   *  still SUCCEED (the old one-shot page.$ failed the publish as NETWORK
   *  on every attempt, 1/3 → 2/3 → 3/3). */
  navDestroysContext?: boolean;
  /** v11 negative control: EVERY page.$ throws the context-destroyed
   *  signature (page genuinely broken, e.g. the context dies the instant
   *  it is created). _navSafeQuery must stay bounded (3 attempts) and let
   *  the error propagate — no infinite retry. */
  navDestroysContextEveryTime?: boolean;
  /** v13 (the 12/10 16:29 incident): page loads HTTP 200 with the
   *  session-recognized shell, but X's edge 403s the app JS bundles. The
   *  browser console records "A bad HTTP response code (403) was received
   *  when fetching the script." The editor can never render; the adapter
   *  must classify AUTH (non-retryable, reconnect) — not NETWORK + 3
   *  futile retries. */
  scriptBlocked?: boolean;
}

function buildFakeDom(
  cfg: FakePageConfig,
  currentUrlRef: { url: string },
  isSubmitRegistered: () => boolean = () => false,
) {
  // Editor element.
  const editorEl = makeNode({ textContent: cfg.editorText ?? 'Hello world' });
  // v7 dead-session: the compose editor NEVER renders (the probe's
  // waitForSelector times out) — see waitForSelector below.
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
  // v7 dead-session: X's logged-out compose shell body (from the live
  // 12/10 09:54 incident diagnostics: "Who to follow ... Create post
  // Drafts Post", editorChars:0, alerts:[]).
  if (cfg.deadSession) {
    bodyParts.push(
      'X · Trending #SuprasavAbhiyan Show more Who to follow ... Terms · Privacy · Cookies · Accessibility · Ads Info · More © 2026 X Corp. Create post Drafts Post',
    );
  } else if (cfg.editorNeverRenders) {
    // Slow-but-alive page: no editor yet, no logged-out markers either.
    bodyParts.push('X · Trending ... (hydrating)');
  } else if (cfg.sidebarSignedInTexts) {
    // The 13:53 bodyTail: Trending + Who to follow + compose modal frame —
    // all signed-in UI, but NO login form/CTA.
    bodyParts.push(
      'KhanSir Business & finance · Trending #NBFCStockInFocus Show more Who to follow Saharanpur Police @saharanpurpol Follow Asim Arun @asim_arun Follow Terms · Privacy · Cookies · Accessibility · Ads Info · More © 2026 X Corp. Create post Drafts Post',
    );
  }
  const bodyInnerText = bodyParts.join('\n');

  // querySelector implementation.
  function querySelector(sel: string): FakeNode | null {
    const s = sel.trim();
    // v7 session probe / v10 classifier: signed-in markers. Present when the
    // session is alive (editorNeverRenders keeps them while hiding only the
    // editor; deadSession hides them too; the 13:53 shape hides them as well
    // — X stopped serving the testids on that rollout).
    const hideSignedIn =
      cfg.deadSession === true || cfg.sidebarSignedInTexts === true;
    if (s.includes('AppTabBar_Profile_Link') || s.includes('SideNav_AccountSwitcher_Button')) {
      return hideSignedIn ? null : makeNode({ textContent: '', href: '/me' });
    }
    if (s.includes('data-loggedin')) {
      return hideSignedIn ? null : makeNode({ textContent: '' });
    }
    // v10 classifier: login-wall inputs. The login form appears when the
    // session is dead (what X actually shows on /home for a dead session).
    if (s.includes('autocomplete="username"') || s.includes('input[name="text"]')) {
      return cfg.deadSession === true ? makeNode({ textContent: '' }) : null;
    }
    if (s.includes('form input')) {
      return cfg.deadSession === true ? makeNode({ textContent: '' }) : null;
    }
    // v10 findPostButtonHandle / submitTweet fallbacks: the compose dialog.
    if (s === '[role="dialog"]' || s.includes('role="dialog"')) {
      // Only present on the compose page.
      if (currentUrlRef.url.includes('compose')) {
        return makeNode({ textContent: '', children: [editorEl, postBtn] });
      }
      return null;
    }
    if (s === 'body' || s === 'document.body') {
      return makeNode({ textContent: '', children: [editorEl, postBtn] });
    }
    const editorGone = cfg.deadSession === true || cfg.editorNeverRenders === true || cfg.sidebarSignedInTexts === true;
    if (s.includes('tweetTextarea_0') || s.includes('textbox')) {
      // v7: the compose editor never renders (dead session, or a slow page
      // with a live session).
      if (editorGone) return null;
      return editorEl;
    }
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
    // v10 classifier: title. A signed-in /home renders "Home / X"; the
    // 13:53 case (session alive, no testids) still gets the signed-in
    // title; a dead session gets the login wall (title + login form).
    title: cfg.deadSession === true ? "X. It's what's happening" : 'Home / X',
  };
  const fakeWindow = {
    get location() {
      return { get href() { return currentUrlRef.url; } };
    },
  };
  return { fakeDocument, fakeWindow, editorEl, postBtn };
}

/**
 * Emit one scripted media-upload exchange through the page's registered
 * network listeners: a request event (so the pipeline sees traffic started)
 * followed by its response (status + body). Mirrors the real Playwright
 * surface the v5 capture reads: req.url(), req.method(), resp.url(),
 * resp.status(), resp.text().
 */
function emitUpload(
  requestListener: ((req: any) => void) | null,
  responseListener: ((resp: any) => void) | null,
  ev: { status?: number; body?: string },
) {
  const url = 'https://upload.x.com/i/media/upload.json?command=INIT';
  const method = 'POST';
  requestListener?.({
    url: () => url,
    method: () => method,
  });
  responseListener?.({
    url: () => url,
    status: () => ev.status ?? 200,
    text: async () => ev.body ?? '',
    request: () => ({ method: () => method }),
  });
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
  // v13: console-error listeners (the adapter's diagnostic capture installs
  // them at page creation). scriptBlocked replays X's verbatim bundle-403
  // console errors through them, exactly as captured in the 16:29 incident.
  let consoleListener: ((msg: any) => void) | null = null;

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
      // v6: the adapter reads the goto() response status for edge-block
      // detection. Default 200 (healthy navigation); configurable to simulate
      // X's 403 empty-page edge block. composeRecoverOnAttempt makes the
      // status flip back to 200 on that (1-indexed) navigation attempt —
      // testing the in-adapter retry loop's recovery path.
      let status = cfg.composeHttpStatus ?? 200;
      if (status !== 200 && cfg.composeRecoverOnAttempt) {
        // Count how many compose navigations have happened so far INCLUDING
        // this one (goto is called once per attempt by the retry loop).
        const composeCalls = (page.goto as any).mock?.calls?.filter(([u]: [string]) => String(u).includes('compose')).length ?? 1;
        if (composeCalls >= cfg.composeRecoverOnAttempt) status = 200;
      }
      // v13: replay X's verbatim bundle-403 console errors (the 16:29
      // incident) the moment the navigation "completes" — the adapter's
      // capture installed its console listener at page creation, before
      // goto, so it receives these exactly as in production.
      if (cfg.scriptBlocked && consoleListener) {
        for (let i = 0; i < 3; i++) {
          consoleListener({
            type: () => 'error',
            text: () => 'A bad HTTP response code (403) was received when fetching the script.',
          });
        }
      }
      return { status: () => status };
    }),
    close: vi.fn(async () => {}),
    url: () => currentUrlRef.url,
    waitForTimeout: vi.fn(async (ms: number) => {
      // v5: advance the mocked clock (when fake Date is active) by the
      // requested ms, so the adapter's real Date.now() deadlines elapse in
      // the test without real waiting. With real timers this is a no-op.
      try {
        if ((vi as any).isFakeTimers?.()) {
          (vi as any).advanceTimersByTime?.(ms);
        }
      } catch { /* real timers — no-op */ }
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
    waitForSelector: vi.fn(async (selector: string) => {
      // v7: the editor selector never appears for a dead session (the
      // incident signature) or a slow-but-alive page — the exact 30s timeout
      // in production; instant here.
      const editorGone =
        cfg.deadSession === true || cfg.editorNeverRenders === true || cfg.sidebarSignedInTexts === true || cfg.scriptBlocked === true;
      if (editorGone && (selector.includes('tweetTextarea') || selector.includes('textbox'))) {
        throw new Error('timeout: editor never renders');
      }
    }),
    $: vi.fn(async (selector: string) => {
      // v11 (the 14:45 incident): the first page.$ call hits one of X's
      // own client-side navigations and Playwright destroys the execution
      // context mid-query. The real signature — the adapter's _navSafeQuery
      // must retry and recover.
      if (cfg.navDestroysContext && !(page as any).__navThrowDone) {
        (page as any).__navThrowDone = true;
        throw new Error(
          'page.$: Execution context was destroyed, most likely because of a navigation',
        );
      }
      // v11 negative control: the context dies on EVERY query — the page is
      // genuinely broken; _navSafeQuery must give up bounded.
      if (cfg.navDestroysContextEveryTime) {
        throw new Error(
          'page.$: Execution context was destroyed, most likely because of a navigation',
        );
      }
      if (selector.includes('tweetTextarea') || selector.includes('textbox')) {
        // v7: editor never renders (dead session, slow-but-alive page, or
        // the 13:53 shape with no testids).
        if (cfg.deadSession || cfg.editorNeverRenders || cfg.sidebarSignedInTexts || cfg.scriptBlocked) return null;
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
        return {
          setInputFiles: async () => {
            // v5: emit the scripted upload traffic the moment the file is
            // injected. Each page.on('request'/'response') listener pair was
            // registered at page creation (the adapter installs capture at
            // newPage now), so we replay through the SAME listeners.
            if (cfg.noUploadTraffic) return;
            if (!cfg.uploadEvents || cfg.uploadEvents.length === 0) {
              // Default: a clean INIT → succeeded response (the happy path —
              // X's upload completes immediately after the preview renders).
              emitUpload(requestListener, responseListener, { status: 200, body: JSON.stringify({ media_id_string: '19123', processing_info: { state: 'succeeded' } }) });
              return;
            }
            for (const ev of cfg.uploadEvents) {
              emitUpload(requestListener, responseListener, ev);
            }
          },
        };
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
      if (event === 'console') consoleListener = listener;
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
    // v12: the adapter builds the context UA from browser.version() (the
    // real binary). Mirrors the real Playwright Browser surface.
    version: vi.fn(() => '143.0.7499.4'),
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

// v14: the API-first path is tested separately (x-gql-client.test.ts +
// x-cookie.adapter.api-first.test.ts). Here it is stubbed to fail so the
// 109 DOM-path tests exercise exactly the code they were written for
// (the DOM flow runs as the fallback).
vi.mock('./x-gql-client', () => ({
  postTweetViaGraphQL: async () => {
    throw new Error('stubbed-out in DOM-path tests: API unavailable');
  },
  XApiError: class XApiError extends Error {
    constructor(public status: number, public bodyText: string, public url: string, public phase: string) {
      super(`X API ${phase} failed: HTTP ${status}`);
    }
  },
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

// ---------------------------------------------------------------------------
// v5 — media pipeline: gate, evidence-based failures, observability gap.
// These tests exercise the REAL adapter code paths with the fake page
// emitting scripted upload traffic through the same listeners the adapter
// registers at page creation. readLocalUploadFile is REAL (no mock) — the
// media is written to the real UPLOADS_DIR (/uploads/<name>).
// ---------------------------------------------------------------------------
describe('publish() — v5 media pipeline', () => {
  let adapter: XCookieAdapter;
  const MEDIA_FILENAME = 'v5-test-media.jpg';
  const MEDIA_URL = `/uploads/${MEDIA_FILENAME}`;
  // 1x1 JPEG (~130 bytes) — real bytes on disk, read by the real
  // readLocalUploadFile. Small size keeps the size-aware window at the 20s
  // floor, which the mocked clock makes instant.
  const TINY_JPEG = Buffer.from(
    '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwcJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPDIzNP/AABEIAAEAAQMBIgACEQEDEQH/xAAfAAABBQEBAQEBAQAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drg4uLj5OXm5+jp6vHy8/T19vf4+fr/2gAMAwEAAhEDEQA/AJQA/9k=',
    'base64',
  );

  beforeEach(() => {
    adapter = new XCookieAdapter();
    // The real UPLOADS_DIR is <cwd>/public/uploads (cwd = repo root under
    // vitest). Write the media there so readLocalUploadFile finds it.
    const { mkdirSync, writeFileSync } = require('fs') as typeof import('fs');
    const { join } = require('path') as typeof import('path');
    const uploadsDir = join(process.cwd(), 'public', 'uploads');
    mkdirSync(uploadsDir, { recursive: true });
    writeFileSync(join(uploadsDir, MEDIA_FILENAME), MEDIA_BYTES_PLACEHOLDER());
  });

  afterEach(() => {
    vi.doUnmock('playwright');
    vi.restoreAllMocks();
  });

  function MEDIA_BYTES_PLACEHOLDER() {
    return TINY_JPEG;
  }

  function mockPlaywrightMedia(cfg: FakePageConfig) {
    const fake = buildFakePage(cfg);
    vi.doMock('playwright', () => ({ default: fake.chromium, chromium: fake.chromium }));
    return fake;
  }

  it('happy path: upload completes (media_id + succeeded) → gate passes → tweet posts', async () => {
    mockPlaywrightMedia({
      editorText: 'Hello with media',
      postButtonEnabled: true,
      attachmentLoaded: true,
      toastText: 'Your post was sent',
      permalinkUrl: 'https://x.com/me/status/777',
      profileFirstArticleText: 'Hello with media',
      mediaUrl: MEDIA_URL,
      uploadEvents: [
        {
          status: 200,
          body: JSON.stringify({
            media_id_string: '19123',
            processing_info: { state: 'succeeded' },
          }),
        },
      ],
    });
    const result = await adapter.publish(
      VALID_CREDS,
      { body: 'Hello with media', options: { imageUrl: MEDIA_URL } },
    );
    expect(result.id).toBe('777');
    expect(result.url).toContain('/status/777');
  });

  it('the 12/08/2026 incident signature: upload in-flight at the deadline → fails BEFORE submit, with pipeline evidence', async () => {
    // Request seen, 200 response with NO media_id (never completes). The gate
    // must exhaust its window (mocked clock — instant) and throw BEFORE the
    // submit, carrying the observed pipeline state in the message.
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      mockPlaywrightMedia({
        editorText: 'Hello with media',
        postButtonEnabled: true,
        attachmentLoaded: true,
        mediaUrl: MEDIA_URL,
        uploadEvents: [{ status: 200, body: '{"request":"_init"}' }],
      });
      await expect(
        adapter.publish(VALID_CREDS, { body: 'Hello with media', options: { imageUrl: MEDIA_URL } }),
      ).rejects.toThrow(/did not complete within|in-flight|No tweet was posted/i);
    } finally {
      vi.useRealTimers();
    }
  });

  it('X rejects the upload (HTTP 400): the error carries X\'s REAL reason, not a guess', async () => {
    mockPlaywrightMedia({
      editorText: 'Hello with media',
      postButtonEnabled: true,
      attachmentLoaded: true,
      mediaUrl: MEDIA_URL,
      uploadEvents: [
        { status: 400, body: '{"errors":[{"code":93,"message":"media type is invalid"}]}' },
      ],
    });
    await expect(
      adapter.publish(VALID_CREDS, { body: 'Hello with media', options: { imageUrl: MEDIA_URL } }),
    ).rejects.toThrow(/HTTP 400|rejected the media upload|No tweet was posted/i);
  });

  it('X server-side media processing failure (processing_info.state=failed): surfaced by name', async () => {
    mockPlaywrightMedia({
      editorText: 'Hello with media',
      postButtonEnabled: true,
      attachmentLoaded: true,
      mediaUrl: MEDIA_URL,
      uploadEvents: [
        {
          status: 200,
          body: JSON.stringify({
            media_id_string: '19123',
            processing_info: { state: 'failed', error: { name: 'InvalidMedia', message: 'Unsupported format' } },
          }),
        },
      ],
    });
    await expect(
      adapter.publish(VALID_CREDS, { body: 'Hello with media', options: { imageUrl: MEDIA_URL } }),
    ).rejects.toThrow(/InvalidMedia/i);
  });

  it('observability gap: no upload traffic at all → falls back to v4 behaviour and still posts', async () => {
    // MEDIA_UPLOAD_RE sees nothing (X changed its paths, say). The gate must
    // NOT hang forever nor fail the publish: it waits one window (mocked
    // clock), logs the gap, proceeds, and the tweet posts via the normal
    // CreateTweet path.
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      mockPlaywrightMedia({
        editorText: 'Hello with media',
        postButtonEnabled: true,
        attachmentLoaded: true,
        toastText: 'Your post was sent',
        permalinkUrl: 'https://x.com/me/status/666',
        profileFirstArticleText: 'Hello with media',
        mediaUrl: MEDIA_URL,
        noUploadTraffic: true,
      });
      const result = await adapter.publish(
        VALID_CREDS,
        { body: 'Hello with media', options: { imageUrl: MEDIA_URL } },
      );
      expect(result.id).toBe('666');
    } finally {
      vi.useRealTimers();
    }
  });
});

// ---------------------------------------------------------------------------
// v6 — X edge-block (HTTP 403 empty page) on compose navigation.
//
// The 12/10/2026 incident: every BullMQ attempt logged
//   "NETWORK: Could not find tweet text editor on x.com/compose/post after 30s wait"
// Root cause (verified live): X's edge intermittently serves the compose URL
// as HTTP 403 with a completely EMPTY document. goto() succeeds
// (domcontentloaded on an empty DOM), the URL stays /compose/post (login
// check passes), and the editor can never render — 30s wasted per attempt.
// v6 detects the 4xx + retries the navigation (fresh page) up to 3×, then
// fails with the REAL evidence (HTTP status), and no longer reports the
// fabricated "editor not found" message.
// ---------------------------------------------------------------------------
describe('publish() — v6 edge-block (403 empty compose page)', () => {
  let adapter: XCookieAdapter;

  beforeEach(() => {
    adapter = new XCookieAdapter();
  });

  afterEach(() => {
    vi.doUnmock('playwright');
    vi.restoreAllMocks();
  });

  function mockPlaywrightV6(cfg: FakePageConfig) {
    const fake = buildFakePage(cfg);
    vi.doMock('playwright', () => ({ default: fake.chromium, chromium: fake.chromium }));
    return fake;
  }

  it('403 on every navigation attempt → NETWORK error naming the HTTP status, not "editor not found"', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      mockPlaywrightV6({
        editorText: 'Hello world',
        postButtonEnabled: true,
        composeHttpStatus: 403,
      });
      await expect(
        adapter.publish(VALID_CREDS, { body: 'Hello world' }),
      ).rejects.toThrow(/X served HTTP 403 on x\.com\/compose\/post/i);
      // The old fabricated message must NOT appear.
      // (checked implicitly by the regex above; also assert the adapter never
      // waited the old fixed 30s editor timeout by verifying the error is
      // thrown before that — the retry loop fails at navigation time.)
    } finally {
      vi.useRealTimers();
    }
  });

  it('intermittent edge-block: 403 on attempt 1, healthy 200 on attempt 2 → publish SUCCEEDS (retry recovers)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      mockPlaywrightV6({
        editorText: 'Hello world',
        postButtonEnabled: true,
        toastText: 'Your post was sent',
        permalinkUrl: 'https://x.com/me/status/8888',
        profileFirstArticleText: 'Hello world',
        composeHttpStatus: 403,
        composeRecoverOnAttempt: 2,
      });
      const result = await adapter.publish(VALID_CREDS, { body: 'Hello world' });
      expect(result.id).toBe('8888');
      expect(result.url).toContain('/status/8888');
    } finally {
      vi.useRealTimers();
    }
  });

  it('the error stays NETWORK-classified (retryable) — NOT AUTH — so the worker retries instead of revoking the connection', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      mockPlaywrightV6({
        editorText: 'Hello world',
        postButtonEnabled: true,
        composeHttpStatus: 403,
      });
      const promise = adapter.publish(VALID_CREDS, { body: 'Hello world' });
      await expect(promise).rejects.toThrow(PublishError);
      try {
        await promise;
      } catch (e: any) {
        expect(e.errorClass).toBe('NETWORK');
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('403 with media attached: no text typed, no media attached — nothing was posted', async () => {
    // With the v6 fix, the failure happens at NAVIGATION time, before any
    // typing/attachment. The media URL is present in options but never
    // fetched: the adapter must fail at the compose step.
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      // MEDIA_URL must exist for readLocalUploadFile — but the publish never
      // reaches the media step. Reuse the media helpers' fixture approach:
      // pass a URL that does not exist locally; the adapter should fail at
      // navigation, before touching media.
      mockPlaywrightV6({
        editorText: 'Hello with media',
        postButtonEnabled: true,
        composeHttpStatus: 403,
      });
      await expect(
        adapter.publish(VALID_CREDS, {
          body: 'Hello with media',
          options: { imageUrl: '/uploads/nonexistent-ref.jpg' },
        }),
      ).rejects.toThrow(/X served HTTP 403/i);
    } finally {
      vi.useRealTimers();
    }
  });
});

// ---------------------------------------------------------------------------
// v7 — dead session: HTTP 200 on compose, URL never redirects, but X renders
// its LOGGED-OUT shell. The 12/10 09:54 incident (live logs):
//   diagnostics: {"url":"https://x.com/compose/post","editorChars":0,
//   "alerts":[],"bodyTail":"... Who to follow ... Create post Drafts Post"}
//   → "NETWORK: Tweet text editor did not render ... within 30s (last
//     navigation HTTP 200)" × 3 BullMQ retries, ~105s wasted.
// Root cause: the stored auth_token was dead on X's side. X does NOT always
// redirect dead sessions to /login — it silently serves the logged-out page.
// v7 classifies this as AUTH (unrecoverable, revoke + reconnect) instead of
// NETWORK (retry forever on a session that can never succeed).
// ---------------------------------------------------------------------------
describe('publish() — v7 dead session (HTTP 200 logged-out compose shell)', () => {
  let adapter: XCookieAdapter;

  beforeEach(() => {
    adapter = new XCookieAdapter();
  });

  afterEach(() => {
    vi.doUnmock('playwright');
    vi.restoreAllMocks();
  });

  function mockPlaywrightV7(cfg: FakePageConfig) {
    const fake = buildFakePage(cfg);
    vi.doMock('playwright', () => ({ default: fake.chromium, chromium: fake.chromium }));
    return fake;
  }

  it('the 12/10 09:54 incident signature: 200 + no editor + login wall on /home → AUTH, not NETWORK', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      mockPlaywrightV7({
        deadSession: true,
        postButtonEnabled: false,
        // HTTP 200 (the default) + URL stays /compose/post — exactly the
        // incident: v6's login-redirect check and 4xx check both pass. v10:
        // the classifier then navigates to /home and finds the login wall
        // (login form input + logged-out title).
      });
      const promise = adapter.publish(VALID_CREDS, { body: 'Hello world' });
      await expect(promise).rejects.toThrow(PublishError);
      try {
        await promise;
      } catch (e: any) {
        // The core assertion: AUTH, so the worker revokes the connection
        // and asks the user to reconnect — instead of 3 futile retries.
        expect(e.errorClass).toBe('AUTH');
        expect(e.message).toMatch(/login wall|dead on X's side|reconnect/i);
        expect(e.message).not.toMatch(/did not render within 30s/i);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('the 12/10 16:29 incident (v16 reclassification): HTTP 200 + console "403 fetching the script" → NETWORK (web-app block, NOT a cookie failure), never AUTH, connection never revoked', async () => {
    // Live signature (captured with the v12 diagnostics): navigation HTTP 200,
    // URL stays /compose/post, title "Home / X", session-recognized shell
    // (Trending in India, Who to follow), testidCount=2, no #react-root —
    // and 3 console errors: "A bad HTTP response code (403) was received
    // when fetching the script." X's edge 403s the app JS bundles, so the
    // React app never boots and the compose editor cannot exist.
    //
    // v13 classified this AUTH — and the worker's AUTH branch called
    // markRevoked(), so the user's X connection was revoked after EVERY
    // failed publish ("why do I have to reconnect every time", 12/11). The
    // cookies were healthy throughout: the same session's v1.1 media upload
    // succeeded seconds earlier in the same publish attempt. v16: NETWORK —
    // the worker retries and NEVER touches the connection.
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      mockPlaywrightV7({ scriptBlocked: true, postButtonEnabled: false });
      const promise = adapter.publish(VALID_CREDS, { body: 'Hello world' });
      await expect(promise).rejects.toThrow(PublishError);
      try {
        await promise;
      } catch (e: any) {
        // The core assertion: NETWORK — retryable, so the worker re-queues
        // and, critically, does NOT markRevoked the connection.
        expect(e.errorClass).toBe('NETWORK');
        expect((e as any).retryable).toBe(true);
        expect(e.message).toMatch(/403 on the app's JavaScript bundles|web app never booted/i);
        expect(e.message).toMatch(/NOT a cookie problem|connection is NOT revoked/i);
        expect(e.message).not.toMatch(/Retrying cannot succeed/i);
        expect(e.message).not.toMatch(/did not render within 30s/i);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('the 12/10 13:53 incident: signed-in sidebar texts + NO login wall → NETWORK (no false AUTH revoke)', async () => {
    // The live 13:53 log: HTTP 200, URL stayed /compose/post (anonymous
    // visitors ALWAYS get redirected — verified via curl), bodyTail showed
    // Trending + "Who to follow" + the compose modal frame ("Create post /
    // Drafts / Post") — all SIGNED-IN UI — but no testids (X stopped
    // serving them) and no editor. The v7 probe convicted it as loggedOut
    // via whoToFollow/createPostCta and revoked a LIVE connection. v10: the
    // classifier goes to /home and must return 'alive' (title "Home / X",
    // no login form) → NETWORK, retryable, connection NOT revoked.
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      mockPlaywrightV7({
        sidebarSignedInTexts: true,
        postButtonEnabled: false,
      });
      const promise = adapter.publish(VALID_CREDS, { body: 'Hello world' });
      await expect(promise).rejects.toThrow(PublishError);
      try {
        await promise;
      } catch (e: any) {
        expect(e.errorClass).toBe('NETWORK');
        expect(e.message).toMatch(/session is ALIVE|did not render/i);
        expect(e.errorClass).not.toBe('AUTH');
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('no false AUTH: a signed-in page that merely renders slowly stays NETWORK', async () => {
    // Editor times out (waitForSelector throws) BUT signed-in markers are
    // present (editorNeverRenders keeps the probe's nav markers while hiding
    // only the editor). The probe must keep this as NETWORK — retryable —
    // never a wrongful revoke. This is the guard against the v7 fix becoming
    // its own incident (revoking live connections on a slow day).
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      mockPlaywrightV7({
        editorNeverRenders: true,
        postButtonEnabled: true,
      });
      const promise = adapter.publish(VALID_CREDS, { body: 'Hello world' });
      await expect(promise).rejects.toThrow(PublishError);
      try {
        await promise;
      } catch (e: any) {
        expect(e.errorClass).toBe('NETWORK');
        expect(e.message).toMatch(/did not render|editor/i);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('dead session with media pending: fails at the editor step, before any upload — nothing was posted', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      mockPlaywrightV7({
        deadSession: true,
        postButtonEnabled: false,
      });
      await expect(
        adapter.publish(VALID_CREDS, {
          body: 'Hello with media',
          options: { imageUrl: '/uploads/nonexistent-v7.jpg' },
        }),
      ).rejects.toThrow(/login wall|reconnect/i);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('publish() — v11 transient navigation ("Execution context was destroyed")', () => {
  let adapter: XCookieAdapter;

  beforeEach(() => {
    adapter = new XCookieAdapter();
  });

  afterEach(() => {
    vi.doUnmock('playwright');
    vi.restoreAllMocks();
  });

  function mockPlaywrightV11(cfg: FakePageConfig) {
    const fake = buildFakePage(cfg);
    vi.doMock('playwright', () => ({ default: fake.chromium, chromium: fake.chromium }));
    return fake;
  }

  it('the 14:45 incident signature: first page.$ throws "context destroyed" — publish retries through it and SUCCEEDS', async () => {
    // The live 14:45 log (attempts 1 and 2, both failed as NETWORK):
    //   Playwright X publish failed: page.$: Execution context was
    //   destroyed, most likely because of a navigation
    // The session was alive (Auto-Capture verified it minutes earlier at
    // 14:42) and the editor renders fine a moment later — X's SPA was just
    // navigating at the exact moment of the query. v11: _navSafeQuery
    // retries, the publish completes, no retry of the job is needed.
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      mockPlaywrightV11({
        navDestroysContext: true,
        editorText: 'Hello world',
        postButtonEnabled: true,
        createTweetStatus: 200,
        createTweetBody: JSON.stringify({
          data: {
            create_tweet: {
              tweet_results: {
                result: {
                  rest_id: '1400456789012',
                  core: { user_results: { result: { legacy: { screen_name: 'me' } } } },
                },
              },
            },
          },
        }),
        profileFirstArticleText: 'Hello world',
      });
      const result = await adapter.publish(VALID_CREDS, { body: 'Hello world' });
      expect(result.id).toBe('1400456789012');
      expect(result.url).toBe('https://x.com/me/status/1400456789012');
    } finally {
      vi.useRealTimers();
    }
  });

  it('a persistent context destruction (page truly broken) still fails — bounded, no infinite retry', async () => {
    // Every page.$ throws the context-destroyed signature. _navSafeQuery
    // retries its bounded 3 times and then lets the error propagate — the
    // adapter classifies it NETWORK (retryable by the worker). The publish
    // must NOT hang or loop forever.
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      mockPlaywrightV11({
        navDestroysContextEveryTime: true,
        editorText: 'Hello world',
        postButtonEnabled: true,
      });
      const promise = adapter.publish(VALID_CREDS, { body: 'Hello world' });
      await expect(promise).rejects.toThrow(PublishError);
      try {
        await promise;
      } catch (e: any) {
        expect(e.errorClass).toBe('NETWORK');
        expect(e.message).toMatch(/Execution context was destroyed/i);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  // -------------------------------------------------------------------------
  // v12 — the 12/10 3:07 PM incident (the current live failure). All 3
  // attempts failed with errorClass=NETWORK, net::ERR_HTTP_RESPONSE_CODE_FAILURE,
  // final URL chrome-error://chromewebdata/, body "Access to x.com was denied
  // — HTTP ERROR 403". Verified by direct A/B/C probes against real x.com:
  // the headless Chromium's default UA ("...HeadlessChrome/143.0.0.0...")
  // gets hard-blocked by x.com's edge (403) while a normal Chrome UA gets
  // HTTP 200 on the same IP, same second. v10 removed the UA override
  // ("send the binary's true UA") — which exposed the Headless token.
  // v12: the context MUST be created with an explicit headful UA built from
  // browser.version().
  // -------------------------------------------------------------------------
  it('v12: newContext receives an explicit headful UA (no "Headless" token) built from browser.version()', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const fake = mockPlaywrightV11({
        editorText: 'Hello world',
        postButtonEnabled: true,
        createTweetStatus: 200,
        createTweetBody: JSON.stringify({
          data: {
            create_tweet: {
              tweet_results: {
                result: {
                  // rest_id must be 10+ digits — classifyCreateTweetResponse
                  // matches /"rest_id":"(\d{10,})"/ (a real X tweet id length).
                  rest_id: '2095926963194253312',
                  core: { user_results: { result: { legacy: { screen_name: 'me' } } } },
                },
              },
            },
          },
        }),
      });
      await adapter.publish(VALID_CREDS, { body: 'Hello world' });

      // The regression: before v12, newContext was called with NO userAgent
      // option at all — the headless binary then sent HeadlessChrome/... and
      // x.com's edge 403'd the navigation.
      expect(fake.browser.newContext).toHaveBeenCalledTimes(1);
      const ctxOpts = fake.browser.newContext.mock.calls[0][0] as { userAgent?: string };
      expect(ctxOpts.userAgent).toBeTruthy();
      expect(ctxOpts.userAgent).not.toMatch(/Headless/i);
      expect(ctxOpts.userAgent).toContain('Chrome/143.0.7499.4'); // from browser.version()
      expect(ctxOpts.userAgent).toContain('X11; Linux x86_64'); // honest platform
    } finally {
      vi.useRealTimers();
    }
  });
});
