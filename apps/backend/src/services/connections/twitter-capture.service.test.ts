// /home/z/my-project/NetAmplify/apps/backend/src/services/connections/twitter-capture.service.test.ts
// Vitest unit tests for the v7 stale-session guard in TwitterCaptureService.
//
// The 12/10 09:54 incident (live logs): captureSession() "completed" 1 second
// after launch — auth_token + ct0 were already in the persistent profile from
// an earlier session, but that session was DEAD on X's side. x.com/home
// rendered logged-out, the @username scrape failed ("using placeholder X
// user"), and the dead cookies were stored. Every subsequent publish then
// failed as NETWORK/"editor did not render".
//
// v7 adds a stale-session guard: after cookies are seen, the service verifies
// x.com/home shows a signed-in page BEFORE accepting. If it renders
// logged-out, the stale auth_token is rejected (the re-poll ignores its value)
// and the service keeps waiting for a real login within the same window.
//
// Playwright is fully mocked (launchPersistentContext + context/page). The
// mock is driven by a cookie TIMELINE: each context.cookies() call advances
// a script clock and returns the tokens defined for that moment. Later
// timeline steps can be held back until a given call count (visibleAfterCall)
// to script "the user logs in later, while the re-poll is waiting".

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// NOTE: we deliberately do NOT mock os.homedir() — the ESM namespace binding
// is non-configurable, so vi.spyOn(os, 'homedir') throws. The service only
// mkdirs ~/.netamplify/chromium-profile-x (Chromium itself is mocked and
// never writes there), which matches the real production layout.

const CAPTURE_TIMEOUT_MS = 5 * 60 * 1000;

/** One point on the cookie timeline. */
interface TimelineStep {
  /** ms offset from capture start. */
  atMs: number;
  /** auth_token value from this point on (omitted = unchanged). */
  auth_token?: string;
  /** ct0 value from this point on (omitted = unchanged). */
  ct0?: string;
  /** Hold this step back until context.cookies() has been called this many
   *  times (1 = visible from the first poll). Used to script "the user
   *  completes a login LATER, while the re-poll loop is waiting". */
  visibleAfterCall?: number;
  /** When this step is reached, advance the (mocked) wall clock to
   *  start + this value — used to expire the 5-minute window instantly. */
  setSystemTimeMs?: number;
}

interface PageScript {
  /** Does x.com/home show a signed-in session (the liveness probe's answer)?
   *  Mutable: tests flip it when the fresh login lands. */
  homeSignedIn: boolean;
  /** @username the side-nav profile link exposes (when signed in). */
  username?: string;
  /** Make the FIRST /home navigation fail (probe-failure path). */
  homeGotoFailsOnce?: boolean;
}

function buildMock(timeline: TimelineStep[], script: PageScript) {
  let nowMs = 0;
  let cookiesCalls = 0;
  let homeGotos = 0;

  const visibleSteps = () => timeline.filter((s) => (s.visibleAfterCall ?? 1) <= cookiesCalls);

  /** Tokens at the current clock position (later steps override). */
  const tokensAt = () => {
    let auth_token = '';
    let ct0 = '';
    for (const s of visibleSteps()) {
      if (s.atMs > nowMs) continue;
      if (s.auth_token) auth_token = s.auth_token;
      if (s.ct0) ct0 = s.ct0;
      if (s.setSystemTimeMs !== undefined) {
        try { vi.setSystemTime(TEST_T0 + s.setSystemTimeMs); } catch { /* real timers */ }
      }
    }
    return { auth_token, ct0 };
  };

  const realCookies = async (): Promise<Array<{ name: string; value: string }>> => {
    cookiesCalls += 1;
    // Advance one poll interval, or fast-forward to the next visible step.
    const next = visibleSteps().find((s) => s.atMs > nowMs);
    nowMs = next ? next.atMs : nowMs + 2000;
    const t = tokensAt();
    const out: Array<{ name: string; value: string }> = [];
    if (t.auth_token) out.push({ name: 'auth_token', value: t.auth_token });
    if (t.ct0) out.push({ name: 'ct0', value: t.ct0 });
    return out;
  };

  const page: any = {
    on: vi.fn(),
    goto: vi.fn(async (url: string) => {
      if (url.includes('/home')) {
        homeGotos += 1;
        if (script.homeGotoFailsOnce && homeGotos === 1) throw new Error('net::ERR_ABORTED');
      }
      return { status: () => 200 };
    }),
    url: () => 'https://x.com/home',
    title: async () => (script.homeSignedIn ? 'Home / X' : "X. It's what's happening"),
    waitForTimeout: vi.fn(async (ms: number) => { nowMs += ms; }),
    $: vi.fn(async (selector: string) => {
      if (selector.includes('AppTabBar_Profile_Link')) {
        return script.homeSignedIn
          ? { getAttribute: async () => `/${script.username ?? 'me'}` }
          : null;
      }
      if (selector.includes('SideNav_AccountSwitcher_Button')) {
        return script.homeSignedIn
          ? { getAttribute: async () => `Account menu, @${script.username ?? 'me'}` }
          : null;
      }
      if (selector.includes('role="link"')) return null; // fallback selector
      return null;
    }),
    evaluate: vi.fn(async (fn: any) => {
      const src = typeof fn === 'function' ? fn.toString() : '';
      // _pageShowsSignedIn probe.
      if (src.includes('AppTabBar_Profile_Link') || src.includes('data-loggedin')) {
        return script.homeSignedIn === true;
      }
      // _logDiagnosticState body-text read.
      if (src.includes('document.body')) {
        return script.homeSignedIn
          ? 'Home Post Explore Notifications'
          : 'Who to follow ... Terms · Privacy · Cookies';
      }
      return '';
    }),
  };

  const context: any = {
    addInitScript: vi.fn(async () => {}),
    cookies: vi.fn(realCookies),
    newPage: vi.fn(async () => page),
    close: vi.fn(async () => {}),
  };

  const chromium: any = { launchPersistentContext: vi.fn(async () => context) };
  return { chromium, context, page, script };
}

/** Fixed wall-clock origin for tests that mock Date (test 3). */
const TEST_T0 = new Date('2026-12-10T09:00:00Z').getTime();

// vi.hoisted: runs before vi.mock factories, giving the 'playwright' mock a
// place to find the per-test mock object (factories cannot close over plain
// test-file variables).
const playwrightState = vi.hoisted(() => ({ current: null as any }));

vi.mock('playwright', () => ({
  chromium: {
    launchPersistentContext: async (...a: any[]) =>
      playwrightState.current!.chromium.launchPersistentContext(...a),
  },
}));

vi.mock('@netamplify/nestjs-libraries/platforms/x/chromium-binary', () => ({
  ensureChromiumAvailable: () => '/fake/chrome',
  findChromiumBinary: () => '/fake/chrome',
}));

// Import the module under test AFTER the mocks are registered (vi.mock is
// hoisted above imports, so plain imports are fine).
import { TwitterCaptureService } from './twitter-capture.service';

/** Install the per-test Playwright mock (called at the top of each test). */
const __setPlaywrightMock = (m: ReturnType<typeof buildMock>) => {
  playwrightState.current = m;
};

describe('TwitterCaptureService — v7 stale-session guard', () => {
  let service: TwitterCaptureService;

  beforeEach(() => {
    service = new TwitterCaptureService();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('fresh login: cookies appear → /home shows signed-in → capture accepted with username', async () => {
    const mock = buildMock(
      [{ atMs: 0 }, { atMs: 8000, auth_token: 'f'.repeat(40), ct0: 'e'.repeat(32) }],
      { homeSignedIn: true, username: 'neerajrawatdev' },
    );
    __setPlaywrightMock(mock);
    const result = await service.captureSession();
    expect(result.authToken).toBe('f'.repeat(40));
    expect(result.ct0).toBe('e'.repeat(32));
    expect(result.username).toBe('neerajrawatdev');
    expect(mock.context.close).toHaveBeenCalled();
  });

  it('the 12/10 09:54 incident: stale cookies + logged-out /home → REJECTED; a later real login is accepted', async () => {
    // auth_token/ct0 present from t=0 (the dead profile session), /home
    // renders logged-out. The guard must reject it and keep waiting; the
    // fresh token appears at t=20s (visible only from cookies() call #2 —
    // i.e. after the guard has already rejected the stale one).
    const stale = 'd'.repeat(40);
    const fresh = 'f'.repeat(40);
    const mock = buildMock(
      [
        { atMs: 0, auth_token: stale, ct0: 'e'.repeat(32) },
        { atMs: 20000, auth_token: fresh, ct0: 'e'.repeat(32), visibleAfterCall: 2 },
      ],
      { homeSignedIn: false, username: 'neerajrawatdev' },
    );
    // /home becomes signed-in the moment the fresh token exists (the probe
    // during the re-verify must see it).
    const origCookies = mock.context.cookies;
    mock.context.cookies = vi.fn(async () => {
      const list = await origCookies();
      if (list.some((c: any) => c.name === 'auth_token' && c.value === fresh)) {
        mock.script.homeSignedIn = true;
      }
      return list;
    });
    __setPlaywrightMock(mock);
    const result = await service.captureSession();
    expect(result.authToken).toBe(fresh);
    expect(result.authToken).not.toBe(stale);
    expect(result.username).toBe('neerajrawatdev');
  });

  it('stale cookies + the user never re-logs-in → fails with a clear stale-session message (dead cookies NOT stored)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(TEST_T0);
    const mock = buildMock(
      [
        { atMs: 0, auth_token: 'd'.repeat(40), ct0: 'e'.repeat(32) },
        // Expire the 5-minute window as soon as the first poll observes the
        // cookies — the re-poll loop then exits without iterating.
        { atMs: 4000, setSystemTimeMs: CAPTURE_TIMEOUT_MS + 10_000 },
      ],
      { homeSignedIn: false },
    );
    __setPlaywrightMock(mock);
    await expect(service.captureSession()).rejects.toThrow(
      /stale|fresh login did not complete|logged-out/i,
    );
  });

  it('probe failure (first /home navigation error) is non-fatal: same valid cookies are re-observed and accepted', async () => {
    const mock = buildMock(
      [
        { atMs: 0 },
        { atMs: 6000, auth_token: 'f'.repeat(40), ct0: 'e'.repeat(32) },
      ],
      { homeSignedIn: true, username: 'neerajrawatdev', homeGotoFailsOnce: true },
    );
    __setPlaywrightMock(mock);
    const result = await service.captureSession();
    expect(result.authToken).toBe('f'.repeat(40));
    expect(result.username).toBe('neerajrawatdev');
  });
});
