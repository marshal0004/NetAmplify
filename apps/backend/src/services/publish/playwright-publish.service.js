"use strict";
var PlaywrightPublishService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.PlaywrightPublishService = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const fs = tslib_1.__importStar(require("fs"));
const path = tslib_1.__importStar(require("path"));
const os = tslib_1.__importStar(require("os"));
const child_process_1 = require("child_process");
const x_publish_helpers_1 = require("../../../../../libraries/nestjs-libraries/src/platforms/x/x-publish-helpers");
function findChromiumBinary() {
    const candidates = [];
    const cacheDir = path.join(os.homedir(), '.cache', 'ms-playwright');
    if (fs.existsSync(cacheDir)) {
        let entries = [];
        try {
            entries = fs.readdirSync(cacheDir);
        }
        catch (_a) {
        }
        for (const entry of entries) {
            if (entry.startsWith('chromium_headless_shell-')) {
                candidates.push(path.join(cacheDir, entry, 'chrome-headless-shell-linux64', 'chrome-headless-shell'));
                candidates.push(path.join(cacheDir, entry, 'chrome-headless-shell-mac', 'chrome-headless-shell'));
            }
            if (entry.startsWith('chromium-') && !entry.includes('headless')) {
                candidates.push(path.join(cacheDir, entry, 'chrome-linux64', 'chrome'));
                candidates.push(path.join(cacheDir, entry, 'chrome-linux', 'chrome'));
                candidates.push(path.join(cacheDir, entry, 'chrome-mac', 'Chromium.app', 'Contents', 'MacOS', 'Chromium'));
            }
        }
    }
    const systemBins = [
        'chromium',
        'chromium-browser',
        'google-chrome',
        'google-chrome-stable',
        'google-chrome-beta',
        'brave-browser',
    ];
    for (const bin of systemBins) {
        try {
            const found = (0, child_process_1.execSync)(`which ${bin} 2>/dev/null`, { encoding: 'utf-8' }).trim();
            if (found)
                candidates.push(found);
        }
        catch (_b) {
        }
    }
    candidates.push('/usr/bin/chromium');
    candidates.push('/usr/bin/chromium-browser');
    candidates.push('/usr/bin/google-chrome');
    candidates.push('/usr/bin/google-chrome-stable');
    candidates.push('/snap/bin/chromium');
    candidates.push('/opt/google/chrome/chrome');
    candidates.push('/opt/chromium/chrome');
    for (const candidate of candidates) {
        try {
            if (fs.existsSync(candidate)) {
                fs.accessSync(candidate, fs.constants.X_OK);
                return candidate;
            }
        }
        catch (_c) {
        }
    }
    return undefined;
}
function describePlaywrightCache() {
    const cacheDir = path.join(os.homedir(), '.cache', 'ms-playwright');
    if (!fs.existsSync(cacheDir)) {
        return `Playwright cache dir does not exist: ${cacheDir}`;
    }
    let entries = [];
    try {
        entries = fs.readdirSync(cacheDir);
    }
    catch (e) {
        return `Cannot read Playwright cache dir ${cacheDir}: ${e}`;
    }
    if (entries.length === 0) {
        return `Playwright cache dir is empty: ${cacheDir}`;
    }
    const lines = [`Playwright cache dir ${cacheDir} contains:`];
    for (const entry of entries) {
        const entryPath = path.join(cacheDir, entry);
        try {
            const subEntries = fs.readdirSync(entryPath);
            lines.push(`  ${entry}/ → [${subEntries.slice(0, 5).join(', ')}${subEntries.length > 5 ? ', ...' : ''}]`);
        }
        catch (_a) {
            lines.push(`  ${entry}/ (cannot read)`);
        }
    }
    return lines.join('\n');
}
let PlaywrightPublishService = PlaywrightPublishService_1 = class PlaywrightPublishService {
    constructor() {
        this._logger = new common_1.Logger(PlaywrightPublishService_1.name);
    }
    async publishToX(req) {
        this._logger.log('Publishing to X via Playwright (headless Chromium)');
        if (!req.cookies.auth_token || !req.cookies.ct0) {
            return {
                id: '',
                url: '',
                success: false,
                error: 'Missing auth_token or ct0 cookie. Please Disconnect and click Auto-Capture again.',
            };
        }
        const tagsLine = req.formatted.hashtags && req.formatted.hashtags.length > 0
            ? '\n' +
                req.formatted.hashtags.map((t) => `#${t}`).join(' ')
            : '';
        const urlLine = req.formatted.url ? '\n' + req.formatted.url : '';
        const tweetText = req.formatted.body + urlLine + tagsLine;
        if (tweetText.length > 280) {
            return {
                id: '',
                url: '',
                success: false,
                error: `Tweet exceeds 280 chars (got ${tweetText.length})`,
            };
        }
        let chromium;
        try {
            const pw = await Promise.resolve().then(() => tslib_1.__importStar(require('playwright')));
            chromium = pw.chromium;
        }
        catch (e) {
            return {
                id: '',
                url: '',
                success: false,
                error: 'Playwright is not installed. Run: pnpm --filter ./apps/backend exec playwright install chromium',
            };
        }
        let browser = null;
        try {
            const executablePath = findChromiumBinary();
            if (executablePath) {
                this._logger.log(`Using Chromium binary: ${executablePath}`);
            }
            else {
                this._logger.warn('No Chromium binary found in Playwright cache OR system paths.\n' +
                    describePlaywrightCache() +
                    '\nTo fix:\n' +
                    '  Option A: Run `pnpm --filter ./apps/backend exec playwright install chromium`\n' +
                    '  Option B (Arch Linux): Run `sudo pacman -S chromium`');
            }
            browser = await chromium.launch(Object.assign(Object.assign({ headless: true }, (executablePath ? { executablePath } : {})), { args: [
                    '--disable-blink-features=AutomationControlled',
                    '--no-sandbox',
                    '--disable-setuid-sandbox',
                    '--disable-dev-shm-usage',
                ] }));
            const context = await browser.newContext({
                userAgent: (0, x_publish_helpers_1.headfulUserAgent)(browser.version()),
                viewport: { width: 1366, height: 768 },
            });
            await context.addCookies([
                {
                    name: 'auth_token',
                    value: req.cookies.auth_token,
                    domain: '.x.com',
                    path: '/',
                    httpOnly: true,
                    secure: true,
                    sameSite: 'Lax',
                },
                {
                    name: 'ct0',
                    value: req.cookies.ct0,
                    domain: '.x.com',
                    path: '/',
                    httpOnly: false,
                    secure: true,
                    sameSite: 'Lax',
                },
            ]);
            const page = await context.newPage();
            this._logger.log('Navigating to https://x.com/compose/post');
            await page.goto('https://x.com/compose/post', {
                waitUntil: 'domcontentloaded',
                timeout: 30000,
            });
            await page.waitForTimeout(5000);
            const currentUrl = page.url();
            if (currentUrl.includes('login') || currentUrl.includes('flow/login')) {
                return {
                    id: '',
                    url: '',
                    success: false,
                    error: 'X session expired. Please Disconnect and click Auto-Capture again.',
                };
            }
            this._logger.log('Finding tweet text editor...');
            const editor = await page.$('[data-testid="tweetTextarea_0"], div[role="textbox"][data-testid="tweetTextarea"], div[role="textbox"][contenteditable="true"]');
            if (!editor) {
                const html = await page.evaluate(() => { var _a, _b; return ((_b = (_a = document.body) === null || _a === void 0 ? void 0 : _a.innerText) === null || _b === void 0 ? void 0 : _b.substring(0, 300)) || ''; });
                return {
                    id: '',
                    url: '',
                    success: false,
                    error: `Could not find tweet text editor on x.com/compose/post. Page text: ${html.substring(0, 200)}`,
                };
            }
            this._logger.log(`Typing tweet text (${tweetText.length} chars)...`);
            await editor.click();
            await page.waitForTimeout(500);
            await page.keyboard.type(tweetText, { delay: 50 });
            await page.waitForTimeout(1000);
            this._logger.log('Clicking Post button...');
            let postButton = await page.$('button[data-testid="tweetButton"]');
            if (!postButton) {
                postButton = await page
                    .evaluateHandle(() => {
                    const roots = [
                        document.querySelector('[role="dialog"]'),
                        document.body,
                    ].filter(Boolean);
                    for (const root of roots) {
                        for (const btn of Array.from(root.querySelectorAll('button'))) {
                            if ((btn.textContent || '').trim() === 'Post' && !btn.disabled) {
                                const rect = btn.getBoundingClientRect();
                                if (rect.width > 0 && rect.height > 0)
                                    return btn;
                            }
                        }
                    }
                    return null;
                })
                    .catch(() => null);
            }
            if (!postButton) {
                const html = await page.evaluate(() => { var _a, _b; return ((_b = (_a = document.body) === null || _a === void 0 ? void 0 : _a.innerText) === null || _b === void 0 ? void 0 : _b.substring(0, 300)) || ''; });
                return {
                    id: '',
                    url: '',
                    success: false,
                    error: `Could not find Post button. Page text: ${html.substring(0, 200)}`,
                };
            }
            const isDisabled = await postButton.isDisabled();
            if (isDisabled) {
                return {
                    id: '',
                    url: '',
                    success: false,
                    error: 'Post button is disabled — tweet text was not entered properly',
                };
            }
            this._logger.log('Clicking Post button (force + JS fallback)...');
            try {
                await postButton.click({ force: true, timeout: 5000 });
            }
            catch (clickErr) {
                this._logger.warn(`Force click failed: ${clickErr === null || clickErr === void 0 ? void 0 : clickErr.message} — using JS click...`);
            }
            await page.evaluate(() => {
                const btn = document.querySelector('button[data-testid="tweetButton"]') ||
                    (() => {
                        const roots = [
                            document.querySelector('[role="dialog"]'),
                            document.body,
                        ].filter(Boolean);
                        for (const root of roots) {
                            for (const b of Array.from(root.querySelectorAll('button'))) {
                                if ((b.textContent || '').trim() === 'Post' && !b.disabled) {
                                    return b;
                                }
                            }
                        }
                        return null;
                    })();
                if (btn)
                    btn.click();
            });
            this._logger.log('Waiting for post confirmation...');
            let posted = false;
            let duplicateError = false;
            for (let i = 0; i < 15; i++) {
                await page.waitForTimeout(1000);
                const state = await page.evaluate(() => {
                    var _a, _b;
                    const url = window.location.href;
                    const bodyText = ((_a = document.body) === null || _a === void 0 ? void 0 : _a.innerText) || '';
                    const editor = document.querySelector('[data-testid="tweetTextarea_0"], div[role="textbox"][data-testid="tweetTextarea"], div[role="textbox"][contenteditable="true"]');
                    const editorEmpty = editor ? ((_b = editor.textContent) === null || _b === void 0 ? void 0 : _b.trim()) === '' : true;
                    const hasToast = bodyText.includes('Your post was sent')
                        || bodyText.includes('Your Post was sent');
                    const hasDuplicateError = bodyText.includes('already said that');
                    return { url, hasToast, editorEmpty, hasDuplicateError };
                });
                if (state.hasDuplicateError) {
                    this._logger.warn('❌ X rejected: "Whoops! You already said that." (duplicate tweet)');
                    duplicateError = true;
                    break;
                }
                if (state.hasToast) {
                    this._logger.log('✅ Success toast detected — tweet posted!');
                    posted = true;
                    break;
                }
                if (!state.url.includes('/compose/post')) {
                    this._logger.log(`✅ URL changed to ${state.url} — tweet posted!`);
                    posted = true;
                    break;
                }
                if (state.editorEmpty) {
                    this._logger.log('✅ Editor cleared — tweet likely posted');
                    posted = true;
                    break;
                }
            }
            const afterUrl = page.url();
            this._logger.log(`After Post click — current URL: ${afterUrl}`);
            if (duplicateError) {
                return {
                    id: '',
                    url: '',
                    success: false,
                    error: 'X rejected this tweet because it is identical to your most recent post. ' +
                        'X does not allow posting the same text twice in a row. ' +
                        'Modify the post text and try again.',
                };
            }
            if (posted) {
                return {
                    id: 'ui-posted',
                    url: 'https://x.com/neerajrawatdev',
                    success: true,
                };
            }
            const pageText = await page.evaluate(() => { var _a, _b; return ((_b = (_a = document.body) === null || _a === void 0 ? void 0 : _a.innerText) === null || _b === void 0 ? void 0 : _b.substring(0, 500)) || ''; });
            return {
                id: '',
                url: '',
                success: false,
                error: `Could not confirm tweet was posted after 15s. ` +
                    `Final URL: ${afterUrl}. ` +
                    `This may mean the Post button click didn't register (X's overlay) ` +
                    `or the tweet was rejected. Page text: ${pageText.substring(0, 300)}`,
            };
        }
        catch (e) {
            this._logger.error(`Playwright X publish failed: ${e === null || e === void 0 ? void 0 : e.message}`, e === null || e === void 0 ? void 0 : e.stack);
            return {
                id: '',
                url: '',
                success: false,
                error: `Playwright error: ${(e === null || e === void 0 ? void 0 : e.message) || String(e)}`,
            };
        }
        finally {
            if (browser) {
                try {
                    await browser.close();
                }
                catch (_a) {
                }
            }
        }
    }
};
exports.PlaywrightPublishService = PlaywrightPublishService;
exports.PlaywrightPublishService = PlaywrightPublishService = PlaywrightPublishService_1 = tslib_1.__decorate([
    (0, common_1.Injectable)()
], PlaywrightPublishService);
//# sourceMappingURL=playwright-publish.service.js.map