// /home/z/my-project/NetAmplify/apps/backend/src/services/connections/twitter-capture.service.test.ts
// Vitest unit tests for the v7/v8 session guards in TwitterCaptureService.
//
// The 12/10 09:54 incident: captureSession() "completed" 1s after launch —
// auth_token + ct0 were already in the persistent profile from an earlier
// session that was dead on X's side; the dead cookies were stored and every
// publish then failed as NETWORK/"editor did not render". v7 added the
// stale-session guard (verify x.com/home is signed-in before accepting).
//
// The 12/10 10:30 incident (browser open 5 min, never auto-closed, X never
// showed Connected) exposed three v7 bugs, fixed in v8:
//   1. FALSE STALE — one goto + fixed 3s sleep + one-shot probe read a
//      not-yet-hydrated page (X's shell/title arrives in seconds; the React
//      side-nav markers mount later) and rejected a possibly-live session.
//      v8 polls every 500ms for up to 15s before declaring loggedOut.
//   2. DEAD END — after the stale verdict the window stayed on /home; the
//      user never got a login form, so no fresh auth_token was ever set and
//      the guard waited the full 5 minutes for nothing. v8 navigates to
//      /i/flow/login with an explicit "LOG IN NOW" instruction.
//   3. CLOSE RACE — when the user closed the window mid-re-poll, the raw
//      Playwright error ("browserContext.cookies: Target page, context or
//      browser has been closed") bubbled out as an INTERNAL error. v8
//      converts it to a clean ServiceError. (Plus: the Next.js dev proxy cut
//      the capture request at 90s — fixed in next.config.ts, 310s.)
//
// Playwright is fully mocked (launchPersistentContext + context/page). The
// mock is driven by a cookie TIMELINE: each context.cookies() call advances
// a script clock and returns the tokens defined for that moment. Tests that
// pass through the 15s liveness poll use fake Date+setTimeout timers driven
// by advanceTimersByTimeAsync (the service's poll loops are real code).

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
   *  Mutable: tests flip it when the fresh login lands.
   *  v9: drives BOTH probe signals — the title signal returns 'Home / X'
   *  when true, and the evaluate() marker probe returns the boolean. */
  homeSignedIn: boolean;
  /** @username the side-nav profile link exposes (when signed in). */
  username?: string;
  /** Make the FIRST /home navigation fail (probe-failure path). */
  homeGotoFailsOnce?: boolean;
  /** v9: force the React marker probe to fail EVEN when homeSignedIn is
   *  true — the exact 13:32 incident shape: title says Home / X, the
   *  side-nav markers never mount. The title signal must carry the day. */
  markersNeverMount?: boolean;
  /** v9: simulate the worst case at the ADVISORY recheck (the 2nd /home
   *  goto, after a fresh login): both probe signals return logged-out
   *  there. The capture must still succeed — the recheck is advisory. */
  advisoryRecheckFails?: boolean;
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
    // v9: title probe is the primary signal. The 2nd /home visit is the
    // advisory recheck — advisoryRecheckFails simulates the probe's worst
    // case there (both signals say logged-out).
    title: async () => {
      if (script.advisoryRecheckFails && homeGotos === 2) {
        return "X. It's what's happening";
      }
      return script.homeSignedIn ? 'Home / X' : "X. It's what's happening";
    },
    waitForTimeout: vi.fn(async (ms: number) => { nowMs += ms; }),
    // v8 scrape: poll for the side-nav profile link (15s in production —
    // resolved/rejected instantly by the mock per the script's homeSignedIn).
    waitForSelector: vi.fn(async (selector: string) => {
      if (selector.includes('AppTabBar_Profile_Link')) {
        if (script.homeSignedIn) return {};
        throw new Error('timeout');
      }
      return {};
    }),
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
      // _pageShowsSignedIn marker probe (v9: secondary signal — see
      // markersNeverMount; advisoryRecheckFails also kills it at the 2nd
      // /home visit, the 13:32 worst case).
      if (src.includes('AppTabBar_Profile_Link') || src.includes('data-loggedin')) {
        if (script.advisoryRecheckFails && homeGotos === 2) return false;
        if (script.markersNeverMount) return false;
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

/** Fixed wall-clock origin for tests that mock Date (tests 3/5). */
const TEST_T0 = new Date('2026-12-10T10:30:00Z').getTime();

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

describe('TwitterCaptureService — v7/v8 session guards', () => {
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
    // No stale path taken: exactly ONE navigation to /i/flow/login (the
    // initial one) — never a second one after a stale verdict.
    const loginGotos = mock.page.goto.mock.calls.filter(
      (c: any[]) => c[0] === 'https://x.com/i/flow/login',
    );
    expect(loginGotos).toHaveLength(1);
  });

  it('the 12/10 09:54 incident: stale cookies + logged-out /home → REJECTED, login page opened, later real login accepted', async () => {
    // auth_token/ct0 present from t=0 (the dead profile session), /home
    // renders logged-out for the FIRST liveness check; the fresh token
    // appears at t=20s (visible only from cookies() call #2 — i.e. after the
    // guard has already rejected the stale one).
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
    vi.setSystemTime(TEST_T0);
    const stale = 'd'.repeat(40);
    const fresh = 'f'.repeat(40);
    const mock = buildMock(
      [
        { atMs: 0, auth_token: stale, ct0: 'e'.repeat(32) },
        { atMs: 20000, auth_token: fresh, ct0: 'e'.repeat(32), visibleAfterCall: 2 },
      ],
      { homeSignedIn: false, username: 'neerajrawatdev' },
    );
    // /home becomes signed-in the moment the fresh token exists. v9 keeps the
    // marker probe failing the whole time (the 13:32 shape) — the title
    // signal must carry the day.
    const origCookies = mock.context.cookies;
    mock.context.cookies = vi.fn(async () => {
      const list = await origCookies();
      if (list.some((c: any) => c.name === 'auth_token' && c.value === fresh)) {
        mock.script.homeSignedIn = true;
      }
      return list;
    });
    __setPlaywrightMock(mock);
    const promise = service.captureSession();
    // Drive through: 15s liveness poll → 2s re-poll wait → advisory recheck.
    await vi.advanceTimersByTimeAsync(60_000);
    const result = await promise;
    expect(result.authToken).toBe(fresh);
    expect(result.authToken).not.toBe(stale);
    expect(result.username).toBe('neerajrawatdev');
    // v8 fix #2: after the stale verdict, the window must be taken to the
    // login flow — on /home the user would stare at a logged-out shell.
    expect(mock.page.goto).toHaveBeenCalledWith(
      'https://x.com/i/flow/login',
      expect.anything(),
    );
  });

  it('the 12/10 13:32 incident: fresh login accepted even if the advisory recheck says loggedOut (no finish-line veto)', async () => {
    // The user re-logged-in (NEW auth_token captured at 13:32:03), but the
    // /home recheck STILL saw no evidence 15s later — v8 rejected the fresh
    // login at the finish line ("The new cookies still show a logged-out
    // x.com/home") and the finally block closed the window: "doesn't
    // connect, doesn't capture, closes itself". v9: the value-change is the
    // proof; the recheck is advisory, so the capture must SUCCEED even with
    // BOTH probe signals failing at the recheck.
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
    vi.setSystemTime(TEST_T0);
    const stale = 'd'.repeat(40);
    const fresh = 'f'.repeat(40);
    const mock = buildMock(
      [
        { atMs: 0, auth_token: stale, ct0: 'e'.repeat(32) },
        { atMs: 20000, auth_token: fresh, ct0: 'e'.repeat(32), visibleAfterCall: 2 },
      ],
      {
        // Stale at the first verify (title logged-out → stale verdict),
        // signed-in after the re-login, then the advisory recheck has BOTH
        // signals fail (worst case) — must NOT veto.
        homeSignedIn: false,
        username: 'neerajrawatdev',
        markersNeverMount: true,
        advisoryRecheckFails: true,
      },
    );
    // Flip to signed-in the moment the fresh token exists (re-login lands;
    // the username scrape then works).
    const origCookies = mock.context.cookies;
    mock.context.cookies = vi.fn(async () => {
      const list = await origCookies();
      if (list.some((c: any) => c.name === 'auth_token' && c.value === fresh)) {
        mock.script.homeSignedIn = true;
      }
      return list;
    });
    __setPlaywrightMock(mock);
    const promise = service.captureSession();
    await vi.advanceTimersByTimeAsync(80_000);
    const result = await promise;
    expect(result.authToken).toBe(fresh);
    expect(result.authToken).not.toBe(stale);
    expect(result.username).toBe('neerajrawatdev');
    expect(mock.context.close).toHaveBeenCalled();
  });

  it('stale cookies + the user never re-logs-in → fails with a clear stale-session message (dead cookies NOT stored)', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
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
    const promise = service.captureSession();
    // Attach the catch handler immediately (timer-driven rejection).
    const settled = promise.catch((e: unknown) => e);
    // Drive through the 15s liveness poll; the re-poll loop then sees the
    // expired clock and throws.
    await vi.advanceTimersByTimeAsync(400_000);
    const outcome = await settled;
    expect(outcome).toBeInstanceOf(Error);
    expect((outcome as Error).message).toMatch(
      /stale|fresh login did not complete|logged-out/i,
    );
    // v8 fix #2: the login page must have been opened for the user.
    expect(mock.page.goto).toHaveBeenCalledWith(
      'https://x.com/i/flow/login',
      expect.anything(),
    );
  });

  it('probe failure (first /home navigation error) is non-fatal: same valid cookies are accepted', async () => {
    // v8 makes liveness a tri-state: 'unavailable' must NOT be treated as
    // stale (v7 logged "non-fatal" and then did the opposite — dead-ended
    // into the 5-min re-poll).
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

  it('v8 fix #3: user closes the window mid-re-poll → clean "closed the browser window" error, not raw Playwright', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
    vi.setSystemTime(TEST_T0);
    const stale = 'd'.repeat(40);
    const mock = buildMock(
      [{ atMs: 0, auth_token: stale, ct0: 'e'.repeat(32) }],
      { homeSignedIn: false },
    );
    // On the first re-poll cookies() call (call #2 overall), the context is
    // already closed — the exact 10:30:31 production race.
    const origCookies = mock.context.cookies;
    let calls = 0;
    mock.context.cookies = vi.fn(async () => {
      calls += 1;
      if (calls >= 2) {
        throw new Error(
          'browserContext.cookies: Target page, context or browser has been closed',
        );
      }
      return origCookies();
    });
    __setPlaywrightMock(mock);
    const promise = service.captureSession();
    // Attach the catch handler immediately so the timer-driven rejection is
    // never unhandled; drive through the 15s liveness poll + first re-poll.
    const settled = promise.catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(60_000);
    const outcome = await settled;
    expect(outcome).toBeInstanceOf(Error);
    expect((outcome as Error).message).toMatch(/closed the browser window/i);
  });
});
