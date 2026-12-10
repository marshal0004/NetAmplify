"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TwitterCaptureService = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const playwright_1 = require("playwright");
const fs = tslib_1.__importStar(require("fs"));
const path = tslib_1.__importStar(require("path"));
const os = tslib_1.__importStar(require("os"));
const error_mapper_1 = require("../../../../../libraries/nestjs-libraries/src/services/error.mapper");
const chromium_binary_1 = require("../../../../../libraries/nestjs-libraries/src/platforms/x/chromium-binary");
const CAPTURE_TIMEOUT_MS = 5 * 60 * 1000;
const POLL_INTERVAL_MS = 2000;
const DIAGNOSTIC_LOG_INTERVAL_MS = 10000;
let TwitterCaptureService = class TwitterCaptureService {
    constructor() {
        this._logger = new common_1.Logger('TwitterCaptureService');
    }
    async captureSession() {
        this._logger.log('Launching headful Chromium for X (Twitter) login capture...');
        let context = null;
        let captureComplete = false;
        try {
            let executablePath;
            try {
                executablePath = (0, chromium_binary_1.ensureChromiumAvailable)(this._logger);
            }
            catch (e) {
                const msg = e instanceof Error ? e.message : String(e);
                throw new error_mapper_1.ServiceError('INTERNAL', msg);
            }
            const userDataDir = path.join(os.homedir(), '.netamplify', 'chromium-profile-x');
            fs.mkdirSync(userDataDir, { recursive: true });
            context = await playwright_1.chromium.launchPersistentContext(userDataDir, Object.assign(Object.assign({ headless: false }, (executablePath ? { executablePath } : {})), { viewport: { width: 1280, height: 800 }, locale: 'en-US', args: [
                    '--disable-blink-features=AutomationControlled',
                    '--disable-features=AutomationControlled,IsolateOrigins,site-per-process',
                    '--disable-dev-shm-usage',
                    '--no-first-run',
                    '--no-default-browser-check',
                    '--disable-infobars',
                ] }));
            await context.addInitScript(() => {
                Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
            });
            this._logger.log(`Chromium launched (headful, persistent profile: ${userDataDir})`);
            const page = await context.newPage();
            this._logger.log('Navigating to https://x.com/i/flow/login ...');
            await page.goto('https://x.com/i/flow/login', {
                waitUntil: 'domcontentloaded',
                timeout: 60000,
            });
            let userClosedBrowser = false;
            page.on('close', () => {
                userClosedBrowser = true;
                if (!captureComplete) {
                    this._logger.warn('User closed the browser window before login completed');
                }
            });
            this._logger.log(`Waiting for user to log in (timeout: ${CAPTURE_TIMEOUT_MS / 1000}s, polling every ${POLL_INTERVAL_MS / 1000}s)...`);
            const startTime = Date.now();
            let authToken = '';
            let ct0 = '';
            let lastDiagnosticLog = 0;
            while (Date.now() - startTime < CAPTURE_TIMEOUT_MS) {
                if (userClosedBrowser) {
                    throw new error_mapper_1.ServiceError('VALIDATION_ERROR', 'You closed the browser window before logging in. Please try again and complete the login.');
                }
                const cookies = await context.cookies('https://x.com');
                for (const cookie of cookies) {
                    if (cookie.name === 'auth_token' && cookie.value) {
                        authToken = cookie.value;
                    }
                    if (cookie.name === 'ct0' && cookie.value) {
                        ct0 = cookie.value;
                    }
                }
                if (authToken && ct0) {
                    this._logger.log('✓ auth_token + ct0 cookies captured');
                    break;
                }
                const now = Date.now();
                if (now - lastDiagnosticLog >= DIAGNOSTIC_LOG_INTERVAL_MS) {
                    lastDiagnosticLog = now;
                    await this._logDiagnosticState(page, cookies, now - startTime);
                }
                await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
            }
            if (!authToken || !ct0) {
                await this._logFinalState(page);
                throw new error_mapper_1.ServiceError('VALIDATION_ERROR', `Login timed out after ${CAPTURE_TIMEOUT_MS / 1000}s — auth_token + ct0 cookies were never set. ` +
                    `X likely blocked the login (bot detection) or you didn't complete the login. ` +
                    `Try again, or use username+password instead of Google SSO, or use the manual cookie input fallback. ` +
                    `See backend [capture poll] / [capture timeout] logs for the browser state.`);
            }
            this._logger.log('Verifying the captured session is actually alive on X (navigating to x.com/home)...');
            let rejectedAuthToken = '';
            const liveness = await this._verifySessionAlive(page);
            if (liveness === 'unavailable') {
                this._logger.warn('Could not verify session liveness (navigation/probe failed) — non-fatal. ' +
                    'Proceeding to the username scrape; the publish-time session guard remains the backstop.');
            }
            if (liveness === 'loggedOut') {
                rejectedAuthToken = authToken;
                this._logger.warn('Stale session detected: auth_token + ct0 exist in the profile but x.com/home shows no ' +
                    'signed-in markers after 15s. These cookies are dead on X\'s side — NOT accepting them. ' +
                    'Opening the login page...');
                try {
                    await page.goto('https://x.com/i/flow/login', {
                        waitUntil: 'domcontentloaded',
                        timeout: 30000,
                    });
                    this._logger.warn('>>> ACTION REQUIRED: the previous X session in this browser profile was STALE. ' +
                        'Please LOG IN NOW in the Chromium window (username + password recommended; Google SSO ' +
                        'is more aggressively blocked). The capture completes automatically once X sets a fresh auth_token.');
                }
                catch (e) {
                    this._logger.warn(`Could not navigate back to the login page (${e instanceof Error ? e.message : String(e)}) — ` +
                        'use the Sign-in button in the window.');
                }
                authToken = '';
                ct0 = '';
                while (Date.now() - startTime < CAPTURE_TIMEOUT_MS) {
                    if (userClosedBrowser) {
                        throw new error_mapper_1.ServiceError('VALIDATION_ERROR', 'You closed the browser window before logging in. Please try again and complete the login.');
                    }
                    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
                    const cookies = await this._pollCookies(context);
                    for (const cookie of cookies) {
                        if (cookie.name === 'auth_token' && cookie.value && cookie.value !== rejectedAuthToken) {
                            authToken = cookie.value;
                        }
                        if (cookie.name === 'ct0' && cookie.value) {
                            ct0 = cookie.value;
                        }
                    }
                    if (authToken && ct0) {
                        this._logger.log('✓ NEW auth_token + ct0 captured after re-login');
                        break;
                    }
                    const now = Date.now();
                    if (now - lastDiagnosticLog >= DIAGNOSTIC_LOG_INTERVAL_MS) {
                        lastDiagnosticLog = now;
                        await this._logDiagnosticState(page, cookies, now - startTime);
                    }
                }
                if (!authToken || !ct0) {
                    await this._logFinalState(page);
                    throw new error_mapper_1.ServiceError('VALIDATION_ERROR', 'The session in the browser profile was stale (x.com rendered logged-out with those cookies). ' +
                        'A fresh login did not complete within the timeout. Please try again and COMPLETE the login ' +
                        'in the opened window (username + password), or use the manual cookie input fallback.');
                }
                this._logger.log('Soft-verifying the NEW session on x.com/home (advisory only)...');
                const recheck = await this._verifySessionAlive(page);
                if (recheck === 'loggedOut') {
                    this._logger.warn('Could not confirm the new session on /home via the side-nav markers (page slow to hydrate, or X ' +
                        'served the logged-out shell). Proceeding anyway — the auth_token VALUE changed, which only happens ' +
                        'on a real server-side login. The publish-time session guard remains the backstop.');
                }
            }
            this._logger.log('Capturing @username from x.com/home ...');
            let username = '';
            try {
                await page.goto('https://x.com/home', {
                    waitUntil: 'domcontentloaded',
                    timeout: 30000,
                });
                await page
                    .waitForSelector('a[data-testid="AppTabBar_Profile_Link"]', { timeout: 15000 })
                    .catch(() => { });
                const usernameSelectors = [
                    'a[data-testid="AppTabBar_Profile_Link"]',
                    'a[role="link"][href^="/"][href*=""]',
                ];
                for (const selector of usernameSelectors) {
                    try {
                        const link = await page.$(selector);
                        if (link) {
                            const href = await link.getAttribute('href');
                            if (href) {
                                const candidate = href.replace(/^\//, '').split('/')[0];
                                if (candidate && !candidate.includes('?') && candidate.length > 0) {
                                    username = candidate;
                                    this._logger.log(`✓ Username captured from ${selector}: @${username}`);
                                    break;
                                }
                            }
                        }
                    }
                    catch (_a) {
                    }
                }
                if (!username) {
                    try {
                        const accountBtn = await page.$('[data-testid="SideNav_AccountSwitcher_Button"]');
                        if (accountBtn) {
                            const ariaLabel = await accountBtn.getAttribute('aria-label');
                            if (ariaLabel) {
                                const match = ariaLabel.match(/@([a-zA-Z0-9_]+)/);
                                if (match) {
                                    username = match[1];
                                    this._logger.log(`✓ Username captured from account switcher: @${username}`);
                                }
                            }
                        }
                    }
                    catch (_b) {
                    }
                }
            }
            catch (e) {
                this._logger.warn(`Failed to scrape @username (non-fatal): ${e instanceof Error ? e.message : String(e)}`);
            }
            if (!username) {
                username = 'X user';
                this._logger.warn('Could not scrape @username — using placeholder "X user"');
            }
            captureComplete = true;
            this._logger.log(`✓ Capture complete: @${username}`);
            return { authToken, ct0, username };
        }
        catch (e) {
            if (e instanceof error_mapper_1.ServiceError) {
                throw e;
            }
            const msg = e instanceof Error ? e.message : String(e);
            this._logger.error(`Capture failed: ${msg}`);
            if (msg.includes('Missing X server') || msg.includes('DISPLAY') || msg.includes('headless')) {
                throw new error_mapper_1.ServiceError('VALIDATION_ERROR', 'Auto-capture requires a desktop display. If running on a server, use the manual cookie input instead.');
            }
            throw new error_mapper_1.ServiceError('INTERNAL', `Twitter capture failed: ${msg}`);
        }
        finally {
            captureComplete = true;
            if (context) {
                try {
                    await context.close();
                    this._logger.log('Chromium closed');
                }
                catch (_c) {
                }
            }
        }
    }
    async _verifySessionAlive(page) {
        try {
            await page.goto('https://x.com/home', {
                waitUntil: 'domcontentloaded',
                timeout: 30000,
            });
        }
        catch (e) {
            this._logger.warn(`_verifySessionAlive: navigation to x.com/home failed (${e instanceof Error ? e.message : String(e)})`);
            return 'unavailable';
        }
        const deadline = Date.now() + 15000;
        while (Date.now() < deadline) {
            if (await this._pageShowsSignedIn(page))
                return 'alive';
            await new Promise((resolve) => setTimeout(resolve, 500));
        }
        return 'loggedOut';
    }
    async _pollCookies(context) {
        try {
            return await context.cookies('https://x.com');
        }
        catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            if (/Target page, context or browser has been closed|Browser has been closed|Target closed/i.test(msg)) {
                throw new error_mapper_1.ServiceError('VALIDATION_ERROR', 'You closed the browser window before the login completed. Please try again and complete the login.');
            }
            throw e;
        }
    }
    async _pageShowsSignedIn(page) {
        try {
            const title = await page.title();
            if (/^Home\s*\/\s*X/i.test(title))
                return true;
        }
        catch (_a) {
        }
        try {
            return await page.evaluate(() => !!document.querySelector('[data-testid="AppTabBar_Profile_Link"]') ||
                !!document.querySelector('[data-testid="SideNav_AccountSwitcher_Button"]') ||
                !!document.querySelector('[data-loggedin="true"]'));
        }
        catch (_b) {
            return false;
        }
    }
    async _logDiagnosticState(page, cookies, elapsedMs) {
        let url = '<unknown>';
        let title = '<no title>';
        let bodyText = '';
        try {
            url = page.url();
            title = await page.title();
            bodyText = await page.evaluate(() => { var _a, _b, _c; return (_c = (_b = (_a = document.body) === null || _a === void 0 ? void 0 : _a.innerText) === null || _b === void 0 ? void 0 : _b.slice(0, 600)) !== null && _c !== void 0 ? _c : ''; });
        }
        catch (_a) {
        }
        const cookieNames = cookies.map((c) => c.name).join(',') || '<none>';
        this._logger.log(`[capture poll] url=${url}\n` +
            `  title="${title}"\n` +
            `  cookies=[${cookieNames}]\n` +
            `  elapsed=${Math.round(elapsedMs / 1000)}s`);
        if (bodyText.includes('An unexpected error occurred') ||
            bodyText.includes('Something went wrong. Try reloading.')) {
            this._logger.error(`[capture] X is showing a bot-block / error page inside Chromium:\n` +
                `  "${bodyText.replace(/\s+/g, ' ').slice(0, 250)}"\n` +
                `  This is X detecting the automated browser and refusing to complete login. ` +
                `auth_token + ct0 will never be set. Aborting.`);
            throw new error_mapper_1.ServiceError('VALIDATION_ERROR', 'X (Twitter) blocked the login inside the browser window with "An unexpected error ' +
                'occurred. Please try again." — this is X\'s bot detection on the automated Chromium. ' +
                'Try again (the persistent profile + stealth flags reduce detection), or log in with ' +
                'username + password instead of Google SSO (Google SSO is more aggressively blocked), ' +
                'or use the manual cookie input fallback (paste auth_token + ct0 directly).');
        }
    }
    async _logFinalState(page) {
        try {
            const url = page.url();
            const title = await page.title();
            this._logger.error(`[capture timeout] auth_token/ct0 never captured.\n` +
                `  Final browser state: url=${url}, title="${title}"\n` +
                `  Most common cause: X blocked the login (bot detection) — review the [capture poll] ` +
                `logs above. If the URL was on accounts.google.com, the Google SSO handoff didn't complete.`);
        }
        catch (_a) {
            this._logger.error('[capture timeout] auth_token/ct0 never captured (browser already closed)');
        }
    }
};
exports.TwitterCaptureService = TwitterCaptureService;
exports.TwitterCaptureService = TwitterCaptureService = tslib_1.__decorate([
    (0, common_1.Injectable)()
], TwitterCaptureService);
//# sourceMappingURL=twitter-capture.service.js.map