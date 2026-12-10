"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const vitest_1 = require("vitest");
const CAPTURE_TIMEOUT_MS = 5 * 60 * 1000;
function buildMock(timeline, script) {
    let nowMs = 0;
    let cookiesCalls = 0;
    let homeGotos = 0;
    const visibleSteps = () => timeline.filter((s) => { var _a; return ((_a = s.visibleAfterCall) !== null && _a !== void 0 ? _a : 1) <= cookiesCalls; });
    const tokensAt = () => {
        let auth_token = '';
        let ct0 = '';
        for (const s of visibleSteps()) {
            if (s.atMs > nowMs)
                continue;
            if (s.auth_token)
                auth_token = s.auth_token;
            if (s.ct0)
                ct0 = s.ct0;
            if (s.setSystemTimeMs !== undefined) {
                try {
                    vitest_1.vi.setSystemTime(TEST_T0 + s.setSystemTimeMs);
                }
                catch (_a) { }
            }
        }
        return { auth_token, ct0 };
    };
    const realCookies = async () => {
        cookiesCalls += 1;
        const next = visibleSteps().find((s) => s.atMs > nowMs);
        nowMs = next ? next.atMs : nowMs + 2000;
        const t = tokensAt();
        const out = [];
        if (t.auth_token)
            out.push({ name: 'auth_token', value: t.auth_token });
        if (t.ct0)
            out.push({ name: 'ct0', value: t.ct0 });
        return out;
    };
    const page = {
        on: vitest_1.vi.fn(),
        goto: vitest_1.vi.fn(async (url) => {
            if (url.includes('/home')) {
                homeGotos += 1;
                if (script.homeGotoFailsOnce && homeGotos === 1)
                    throw new Error('net::ERR_ABORTED');
            }
            return { status: () => 200 };
        }),
        url: () => 'https://x.com/home',
        title: async () => {
            if (script.advisoryRecheckFails && homeGotos === 2) {
                return "X. It's what's happening";
            }
            return script.homeSignedIn ? 'Home / X' : "X. It's what's happening";
        },
        waitForTimeout: vitest_1.vi.fn(async (ms) => { nowMs += ms; }),
        waitForSelector: vitest_1.vi.fn(async (selector) => {
            if (selector.includes('AppTabBar_Profile_Link')) {
                if (script.homeSignedIn)
                    return {};
                throw new Error('timeout');
            }
            return {};
        }),
        $: vitest_1.vi.fn(async (selector) => {
            if (selector.includes('AppTabBar_Profile_Link')) {
                return script.homeSignedIn
                    ? { getAttribute: async () => { var _a; return `/${(_a = script.username) !== null && _a !== void 0 ? _a : 'me'}`; } }
                    : null;
            }
            if (selector.includes('SideNav_AccountSwitcher_Button')) {
                return script.homeSignedIn
                    ? { getAttribute: async () => { var _a; return `Account menu, @${(_a = script.username) !== null && _a !== void 0 ? _a : 'me'}`; } }
                    : null;
            }
            if (selector.includes('role="link"'))
                return null;
            return null;
        }),
        evaluate: vitest_1.vi.fn(async (fn) => {
            const src = typeof fn === 'function' ? fn.toString() : '';
            if (src.includes('AppTabBar_Profile_Link') || src.includes('data-loggedin')) {
                if (script.advisoryRecheckFails && homeGotos === 2)
                    return false;
                if (script.markersNeverMount)
                    return false;
                return script.homeSignedIn === true;
            }
            if (src.includes('document.body')) {
                return script.homeSignedIn
                    ? 'Home Post Explore Notifications'
                    : 'Who to follow ... Terms · Privacy · Cookies';
            }
            return '';
        }),
    };
    const context = {
        addInitScript: vitest_1.vi.fn(async () => { }),
        cookies: vitest_1.vi.fn(realCookies),
        newPage: vitest_1.vi.fn(async () => page),
        close: vitest_1.vi.fn(async () => { }),
    };
    const chromium = { launchPersistentContext: vitest_1.vi.fn(async () => context) };
    return { chromium, context, page, script };
}
const TEST_T0 = new Date('2026-12-10T10:30:00Z').getTime();
const playwrightState = vitest_1.vi.hoisted(() => ({ current: null }));
vitest_1.vi.mock('playwright', () => ({
    chromium: {
        launchPersistentContext: async (...a) => playwrightState.current.chromium.launchPersistentContext(...a),
    },
}));
vitest_1.vi.mock('@netamplify/nestjs-libraries/platforms/x/chromium-binary', () => ({
    ensureChromiumAvailable: () => '/fake/chrome',
    findChromiumBinary: () => '/fake/chrome',
}));
const twitter_capture_service_1 = require("./twitter-capture.service");
const __setPlaywrightMock = (m) => {
    playwrightState.current = m;
};
(0, vitest_1.describe)('TwitterCaptureService — v7/v8 session guards', () => {
    let service;
    (0, vitest_1.beforeEach)(() => {
        service = new twitter_capture_service_1.TwitterCaptureService();
    });
    (0, vitest_1.afterEach)(() => {
        vitest_1.vi.useRealTimers();
        vitest_1.vi.restoreAllMocks();
    });
    (0, vitest_1.it)('fresh login: cookies appear → /home shows signed-in → capture accepted with username', async () => {
        const mock = buildMock([{ atMs: 0 }, { atMs: 8000, auth_token: 'f'.repeat(40), ct0: 'e'.repeat(32) }], { homeSignedIn: true, username: 'neerajrawatdev' });
        __setPlaywrightMock(mock);
        const result = await service.captureSession();
        (0, vitest_1.expect)(result.authToken).toBe('f'.repeat(40));
        (0, vitest_1.expect)(result.ct0).toBe('e'.repeat(32));
        (0, vitest_1.expect)(result.username).toBe('neerajrawatdev');
        (0, vitest_1.expect)(mock.context.close).toHaveBeenCalled();
        const loginGotos = mock.page.goto.mock.calls.filter((c) => c[0] === 'https://x.com/i/flow/login');
        (0, vitest_1.expect)(loginGotos).toHaveLength(1);
    });
    (0, vitest_1.it)('the 12/10 09:54 incident: stale cookies + logged-out /home → REJECTED, login page opened, later real login accepted', async () => {
        vitest_1.vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
        vitest_1.vi.setSystemTime(TEST_T0);
        const stale = 'd'.repeat(40);
        const fresh = 'f'.repeat(40);
        const mock = buildMock([
            { atMs: 0, auth_token: stale, ct0: 'e'.repeat(32) },
            { atMs: 20000, auth_token: fresh, ct0: 'e'.repeat(32), visibleAfterCall: 2 },
        ], { homeSignedIn: false, username: 'neerajrawatdev' });
        const origCookies = mock.context.cookies;
        mock.context.cookies = vitest_1.vi.fn(async () => {
            const list = await origCookies();
            if (list.some((c) => c.name === 'auth_token' && c.value === fresh)) {
                mock.script.homeSignedIn = true;
            }
            return list;
        });
        __setPlaywrightMock(mock);
        const promise = service.captureSession();
        await vitest_1.vi.advanceTimersByTimeAsync(60000);
        const result = await promise;
        (0, vitest_1.expect)(result.authToken).toBe(fresh);
        (0, vitest_1.expect)(result.authToken).not.toBe(stale);
        (0, vitest_1.expect)(result.username).toBe('neerajrawatdev');
        (0, vitest_1.expect)(mock.page.goto).toHaveBeenCalledWith('https://x.com/i/flow/login', vitest_1.expect.anything());
    });
    (0, vitest_1.it)('the 12/10 13:32 incident: fresh login accepted even if the advisory recheck says loggedOut (no finish-line veto)', async () => {
        vitest_1.vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
        vitest_1.vi.setSystemTime(TEST_T0);
        const stale = 'd'.repeat(40);
        const fresh = 'f'.repeat(40);
        const mock = buildMock([
            { atMs: 0, auth_token: stale, ct0: 'e'.repeat(32) },
            { atMs: 20000, auth_token: fresh, ct0: 'e'.repeat(32), visibleAfterCall: 2 },
        ], {
            homeSignedIn: false,
            username: 'neerajrawatdev',
            markersNeverMount: true,
            advisoryRecheckFails: true,
        });
        const origCookies = mock.context.cookies;
        mock.context.cookies = vitest_1.vi.fn(async () => {
            const list = await origCookies();
            if (list.some((c) => c.name === 'auth_token' && c.value === fresh)) {
                mock.script.homeSignedIn = true;
            }
            return list;
        });
        __setPlaywrightMock(mock);
        const promise = service.captureSession();
        await vitest_1.vi.advanceTimersByTimeAsync(80000);
        const result = await promise;
        (0, vitest_1.expect)(result.authToken).toBe(fresh);
        (0, vitest_1.expect)(result.authToken).not.toBe(stale);
        (0, vitest_1.expect)(result.username).toBe('neerajrawatdev');
        (0, vitest_1.expect)(mock.context.close).toHaveBeenCalled();
    });
    (0, vitest_1.it)('stale cookies + the user never re-logs-in → fails with a clear stale-session message (dead cookies NOT stored)', async () => {
        vitest_1.vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
        vitest_1.vi.setSystemTime(TEST_T0);
        const mock = buildMock([
            { atMs: 0, auth_token: 'd'.repeat(40), ct0: 'e'.repeat(32) },
            { atMs: 4000, setSystemTimeMs: CAPTURE_TIMEOUT_MS + 10000 },
        ], { homeSignedIn: false });
        __setPlaywrightMock(mock);
        const promise = service.captureSession();
        const settled = promise.catch((e) => e);
        await vitest_1.vi.advanceTimersByTimeAsync(400000);
        const outcome = await settled;
        (0, vitest_1.expect)(outcome).toBeInstanceOf(Error);
        (0, vitest_1.expect)(outcome.message).toMatch(/stale|fresh login did not complete|logged-out/i);
        (0, vitest_1.expect)(mock.page.goto).toHaveBeenCalledWith('https://x.com/i/flow/login', vitest_1.expect.anything());
    });
    (0, vitest_1.it)('probe failure (first /home navigation error) is non-fatal: same valid cookies are accepted', async () => {
        const mock = buildMock([
            { atMs: 0 },
            { atMs: 6000, auth_token: 'f'.repeat(40), ct0: 'e'.repeat(32) },
        ], { homeSignedIn: true, username: 'neerajrawatdev', homeGotoFailsOnce: true });
        __setPlaywrightMock(mock);
        const result = await service.captureSession();
        (0, vitest_1.expect)(result.authToken).toBe('f'.repeat(40));
        (0, vitest_1.expect)(result.username).toBe('neerajrawatdev');
    });
    (0, vitest_1.it)('v8 fix #3: user closes the window mid-re-poll → clean "closed the browser window" error, not raw Playwright', async () => {
        vitest_1.vi.useFakeTimers({ toFake: ['Date', 'setTimeout'] });
        vitest_1.vi.setSystemTime(TEST_T0);
        const stale = 'd'.repeat(40);
        const mock = buildMock([{ atMs: 0, auth_token: stale, ct0: 'e'.repeat(32) }], { homeSignedIn: false });
        const origCookies = mock.context.cookies;
        let calls = 0;
        mock.context.cookies = vitest_1.vi.fn(async () => {
            calls += 1;
            if (calls >= 2) {
                throw new Error('browserContext.cookies: Target page, context or browser has been closed');
            }
            return origCookies();
        });
        __setPlaywrightMock(mock);
        const promise = service.captureSession();
        const settled = promise.catch((e) => e);
        await vitest_1.vi.advanceTimersByTimeAsync(60000);
        const outcome = await settled;
        (0, vitest_1.expect)(outcome).toBeInstanceOf(Error);
        (0, vitest_1.expect)(outcome.message).toMatch(/closed the browser window/i);
    });
});
//# sourceMappingURL=twitter-capture.service.test.js.map