"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.findChromiumBinary = findChromiumBinary;
exports.ensureChromiumAvailable = ensureChromiumAvailable;
const tslib_1 = require("tslib");
const fs = tslib_1.__importStar(require("fs"));
const path = tslib_1.__importStar(require("path"));
const os = tslib_1.__importStar(require("os"));
const child_process_1 = require("child_process");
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
            }
            if (entry.startsWith('chromium-') && !entry.includes('headless')) {
                candidates.push(path.join(cacheDir, entry, 'chrome-linux64', 'chrome'));
                candidates.push(path.join(cacheDir, entry, 'chrome-linux', 'chrome'));
            }
        }
    }
    const systemBins = ['chromium', 'chromium-browser', 'google-chrome', 'google-chrome-stable'];
    for (const bin of systemBins) {
        try {
            const found = (0, child_process_1.execSync)(`which ${bin} 2>/dev/null`, { encoding: 'utf-8' }).trim();
            if (found)
                candidates.push(found);
        }
        catch (_b) {
        }
    }
    candidates.push('/usr/bin/chromium', '/usr/bin/google-chrome');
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
function ensureChromiumAvailable(logger) {
    var _a, _b, _c;
    const found = findChromiumBinary();
    if (found) {
        return found;
    }
    (_a = logger === null || logger === void 0 ? void 0 : logger.warn) === null || _a === void 0 ? void 0 : _a.call(logger, 'Playwright Chromium not found in cache or PATH. Auto-installing via `npx playwright install chromium` (this can take 1-10 min on slow networks)...');
    try {
        (0, child_process_1.execSync)('npx --yes playwright install chromium', {
            stdio: 'pipe',
            timeout: 10 * 60 * 1000,
            encoding: 'utf-8',
        });
        (_b = logger === null || logger === void 0 ? void 0 : logger.log) === null || _b === void 0 ? void 0 : _b.call(logger, 'Playwright Chromium auto-install completed.');
    }
    catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        (_c = logger === null || logger === void 0 ? void 0 : logger.error) === null || _c === void 0 ? void 0 : _c.call(logger, `Playwright Chromium auto-install failed: ${msg}`);
        throw new Error('Playwright Chromium binary is missing and auto-install failed.\n' +
            `Auto-install error: ${msg}\n\n` +
            'Manual fix — run these commands in your terminal:\n' +
            '  curl -L -o /tmp/chromium.zip https://cdn.playwright.dev/builds/cft/145.0.7632.6/linux64/chrome-linux64.zip\n' +
            '  rm -rf ~/.cache/ms-playwright/chromium-1208\n' +
            '  mkdir -p ~/.cache/ms-playwright/chromium-1208\n' +
            '  unzip /tmp/chromium.zip -d ~/.cache/ms-playwright/chromium-1208/\n' +
            '  chmod +x ~/.cache/ms-playwright/chromium-1208/chrome-linux64/chrome\n' +
            '  rm /tmp/chromium.zip');
    }
    const afterInstall = findChromiumBinary();
    if (!afterInstall) {
        throw new Error('Playwright Chromium auto-install reported success but no executable was found. ' +
            'Run the manual curl+unzip commands (see earlier log) or `npx playwright install chromium` from your shell.');
    }
    return afterInstall;
}
//# sourceMappingURL=chromium-binary.js.map