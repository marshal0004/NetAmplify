"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.XCookieAdapter = exports.findChromiumBinary = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const adapter_interface_1 = require("../adapter.interface");
const fs = tslib_1.__importStar(require("fs"));
const path = tslib_1.__importStar(require("path"));
const os = tslib_1.__importStar(require("os"));
const chromium_binary_1 = require("./chromium-binary");
Object.defineProperty(exports, "findChromiumBinary", { enumerable: true, get: function () { return chromium_binary_1.findChromiumBinary; } });
const uploads_dir_1 = require("../../services/uploads-dir");
const x_publish_helpers_1 = require("./x-publish-helpers");
const x_gql_client_1 = require("./x-gql-client");
let XCookieAdapter = class XCookieAdapter {
    constructor() {
        this._logger = new common_1.Logger('XCookieAdapter');
        this.platform = 'TWITTER_COOKIE';
        this.name = 'X (Twitter)';
        this.toolTip = 'Log in to X (Twitter) — we auto-capture your session securely';
        this.kind = 'SIMPLE';
    }
    configured() {
        return true;
    }
    async validateCredentials(input) {
        const authToken = input.authToken;
        const ct0 = input.ct0;
        if (!authToken || typeof authToken !== 'string') {
            throw new adapter_interface_1.PublishError('VALIDATION', 'auth_token cookie is required');
        }
        if (!ct0 || typeof ct0 !== 'string') {
            throw new adapter_interface_1.PublishError('VALIDATION', 'ct0 cookie is required');
        }
        if (!/^[a-f0-9]{40}$/i.test(authToken)) {
            throw new adapter_interface_1.PublishError('VALIDATION', 'auth_token must be a 40-char hex string');
        }
        if (!/^[a-f0-9]{32,}$/i.test(ct0)) {
            throw new adapter_interface_1.PublishError('VALIDATION', 'ct0 must be at least 32 hex chars');
        }
        return {
            identity: {
                id: authToken.substring(0, 16),
                username: 'Connected via Cookie',
            },
            credentials: { authToken, ct0 },
        };
    }
    async publish(credentials, formatted) {
        var _a, _b, _c, _d, _e, _f, _g;
        const creds = credentials;
        if (!creds.authToken || !creds.ct0) {
            throw new adapter_interface_1.PublishError('AUTH', 'X cookie credentials missing — user must reconnect');
        }
        const opts = ((_a = formatted.options) !== null && _a !== void 0 ? _a : {});
        const attempt = Number.isInteger(opts.__xAttempt) ? opts.__xAttempt : 0;
        const built = (0, x_publish_helpers_1.buildTweetText)(formatted.body, formatted.url, formatted.hashtags);
        if (built.length === 0) {
            throw new adapter_interface_1.PublishError('VALIDATION', 'Tweet text is empty after formatting');
        }
        if (built.length > x_publish_helpers_1.MAX_TWEET_LENGTH) {
            throw new adapter_interface_1.PublishError('VALIDATION', `Tweet exceeds ${x_publish_helpers_1.MAX_TWEET_LENGTH} chars (got ${built.length})`);
        }
        const tweetText = (0, x_publish_helpers_1.appendDedupeSuffix)(built.text, attempt, x_publish_helpers_1.MAX_TWEET_LENGTH);
        if (attempt > 0) {
            this._logger.log(`Retry attempt ${attempt} — applied dedupe suffix (text length ${built.length} → ${tweetText.length})`);
        }
        if (process.env.X_PUBLISH_API_FIRST !== '0') {
            try {
                const media = this._readMediaForApi(formatted);
                const result = await (0, x_gql_client_1.postTweetViaGraphQL)({ authToken: creds.authToken, ct0: creds.ct0 }, tweetText, Object.assign({ logger: this._logger }, (media ? { mediaBuffer: media.buffer, mediaMimeType: media.mimeType } : {})));
                this._logger.log(`X API publish succeeded on the API-first path — tweet ${result.tweetId} (${result.url}); no browser was launched`);
                return { id: result.tweetId, url: result.url };
            }
            catch (apiErr) {
                this._logger.warn(`X API-first path failed (${apiErr instanceof x_gql_client_1.XApiError ? `HTTP ${apiErr.status}: ${apiErr.message}` : String(apiErr)}) — falling back to the DOM publish path`);
            }
        }
        let chromium;
        try {
            const pw = await Promise.resolve().then(() => tslib_1.__importStar(require('playwright')));
            chromium = pw.chromium;
        }
        catch (_h) {
            throw new adapter_interface_1.PublishError('NETWORK', 'Playwright is not installed. Run: pnpm --filter ./apps/backend exec playwright install chromium');
        }
        let executablePath;
        try {
            executablePath = (0, chromium_binary_1.ensureChromiumAvailable)(this._logger);
        }
        catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            throw new adapter_interface_1.PublishError('NETWORK', msg);
        }
        let browser = null;
        try {
            browser = await chromium.launch(Object.assign(Object.assign({ headless: true }, (executablePath ? { executablePath } : {})), { args: [
                    '--disable-blink-features=AutomationControlled',
                    '--no-sandbox',
                    '--disable-setuid-sandbox',
                    '--disable-dev-shm-usage',
                ] }));
            const context = await browser.newContext({
                userAgent: (0, x_publish_helpers_1.headfulUserAgent)(browser.version()),
                viewport: { width: 1366, height: 768 },
                locale: 'en-US',
            });
            await context.addInitScript(() => {
                Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
            });
            await context.addCookies([
                {
                    name: 'auth_token',
                    value: creds.authToken,
                    domain: '.x.com',
                    path: '/',
                    httpOnly: true,
                    secure: true,
                    sameSite: 'None',
                },
                {
                    name: 'ct0',
                    value: creds.ct0,
                    domain: '.x.com',
                    path: '/',
                    httpOnly: false,
                    secure: true,
                    sameSite: 'Lax',
                },
            ]);
            let page = await context.newPage();
            const mediaUploadEvents = [];
            const captureT0 = Date.now();
            const pageErrors = [];
            const failedLoads = [];
            const createTweetCaptureRef = {
                current: null,
            };
            const createTweetRequestObservedRef = { current: false };
            this._installCapture(page, mediaUploadEvents, captureT0, createTweetCaptureRef, createTweetRequestObservedRef, { pageErrors, failedLoads });
            const editorSelector = '[data-testid="tweetTextarea_0"], div[role="textbox"][data-testid="tweetTextarea"], div[role="textbox"][contenteditable="true"]';
            const NAV_MAX_ATTEMPTS = 3;
            let navResponse = null;
            let navBodyChildren = -1;
            let lastNavError = null;
            for (let navAttempt = 1; navAttempt <= NAV_MAX_ATTEMPTS; navAttempt++) {
                try {
                    navResponse = await page.goto('https://x.com/compose/post', {
                        waitUntil: 'domcontentloaded',
                        timeout: 90000,
                    });
                }
                catch (e) {
                    lastNavError = (e === null || e === void 0 ? void 0 : e.message) || String(e);
                    continue;
                }
                await page.waitForTimeout(5000);
                const currentUrl = page.url();
                if (currentUrl.includes('login') || currentUrl.includes('flow/login')) {
                    throw new adapter_interface_1.PublishError('AUTH', 'X session expired — cookies are invalid. Please reconnect.');
                }
                const status = (_c = (_b = navResponse === null || navResponse === void 0 ? void 0 : navResponse.status) === null || _b === void 0 ? void 0 : _b.call(navResponse)) !== null && _c !== void 0 ? _c : 0;
                if (status >= 400 || status === 0) {
                    try {
                        navBodyChildren = await page.evaluate(() => (document.body ? document.body.children.length : -1));
                    }
                    catch (_j) {
                        navBodyChildren = -1;
                    }
                    this._logger.warn(`compose navigation attempt ${navAttempt}/${NAV_MAX_ATTEMPTS}: HTTP ${status} on x.com/compose/post` +
                        ` (body children: ${navBodyChildren}) — X edge block signature, retrying with a fresh page`);
                    if (navAttempt < NAV_MAX_ATTEMPTS) {
                        try {
                            await page.close();
                        }
                        catch (_k) { }
                        page = await context.newPage();
                        this._installCapture(page, mediaUploadEvents, captureT0, createTweetCaptureRef, { current: false }, { pageErrors, failedLoads });
                        continue;
                    }
                    await this._dumpFailureDiagnostics(page, null, false, mediaUploadEvents, { pageErrors, failedLoads });
                    throw new adapter_interface_1.PublishError('NETWORK', `X served HTTP ${status} on x.com/compose/post with an empty page ` +
                        `(body children: ${navBodyChildren}) — X edge block. No text was typed, no media was attached, nothing was posted. ` +
                        `Retried navigation ${NAV_MAX_ATTEMPTS}× without success.`);
                }
                break;
            }
            let editor = await this._navSafeQuery(page, editorSelector);
            if (!editor) {
                try {
                    await page.waitForSelector(editorSelector, { timeout: 30000 });
                    editor = await this._navSafeQuery(page, editorSelector);
                }
                catch (_l) {
                    await this._dumpFailureDiagnostics(page, null, false, mediaUploadEvents, { pageErrors, failedLoads });
                    const finalUrl = page.url();
                    if (finalUrl.includes('login') || finalUrl.includes('flow/login')) {
                        throw new adapter_interface_1.PublishError('AUTH', 'X redirected compose → login after the 5s check — cookies are invalid. Please reconnect.');
                    }
                    const verdict = await this._classifySession(page);
                    if (verdict === 'loggedOut') {
                        throw new adapter_interface_1.PublishError('AUTH', `X showed an actual login wall on x.com/home (login form or sign-in CTA) — ` +
                            `the session cookies are dead on X's side. The compose editor can never render ` +
                            `without a signed-in session, so retrying cannot succeed. Nothing was typed, nothing ` +
                            `was attached, no tweet was posted. Please reconnect the X connection ` +
                            `(re-capture validates the session is live before accepting it).`);
                    }
                    const scriptBlockErrors = (pageErrors || []).filter((p) => p.includes('403') && p.includes('fetching the script'));
                    if (scriptBlockErrors.length > 0) {
                        throw new adapter_interface_1.PublishError('AUTH', `X served the page (HTTP 200) but returned 403 on the app's JavaScript bundles ` +
                            `(${scriptBlockErrors.length} blocked) — the X app never booted, so the compose ` +
                            `editor cannot exist. This is X denying the app to THIS session, not a network issue ` +
                            `and not a timing race. Retrying cannot succeed — the session needs to be refreshed. ` +
                            `Nothing was typed, nothing was attached, no tweet was posted. ` +
                            `Fix: Disconnect the X connection and re-run Auto-Capture. If the block persists on ` +
                            `a fresh session, the account or IP is flagged by X — wait or switch network; and ` +
                            `plan the move to the official X API for reliable posting.`);
                    }
                    throw new adapter_interface_1.PublishError('NETWORK', `Tweet text editor did not render on x.com/compose/post within 30s ` +
                        `(last navigation HTTP ${(_e = (_d = navResponse === null || navResponse === void 0 ? void 0 : navResponse.status) === null || _d === void 0 ? void 0 : _d.call(navResponse)) !== null && _e !== void 0 ? _e : '?'}${lastNavError ? `, navigation error: ${lastNavError}` : ''}). ` +
                        `Final URL: ${finalUrl}. Session check: ${verdict === 'alive'
                            ? 'session is ALIVE on x.com/home (title "Home / X") — the editor simply did not render in time; a retry has a real chance'
                            : 'session state ambiguous — a retry has a real chance; the connection was NOT revoked'}.`);
                }
            }
            if (!editor) {
                throw new adapter_interface_1.PublishError('NETWORK', 'Tweet text editor found but null after wait');
            }
            await editor.click();
            await page.waitForTimeout(500);
            await page.keyboard.type(tweetText, { delay: 50 });
            await page.waitForTimeout(1000);
            const textLanded = await page.evaluate((expected) => {
                const el = document.querySelector('[data-testid="tweetTextarea_0"], div[role="textbox"][data-testid="tweetTextarea"], div[role="textbox"][contenteditable="true"]');
                if (!el)
                    return false;
                const got = (el.textContent || '').trim();
                if (got.length === 0)
                    return false;
                const expectedPrefix = expected.split(/\s/)[0] || expected;
                return got.startsWith(expectedPrefix);
            }, tweetText);
            if (!textLanded) {
                throw new adapter_interface_1.PublishError('NETWORK', 'Tweet text did not land in the X compose editor — the keystrokes went nowhere. Aborting before clicking Post.');
            }
            const mediaUrl = opts.imageUrl;
            let imageAttached = false;
            let mediaBytes = 0;
            if (mediaUrl) {
                const isVideo = (0, uploads_dir_1.isVideoMedia)(mediaUrl);
                this._logger.log(`Media URL provided, attempting to attach: ${mediaUrl} (type: ${isVideo ? 'video' : 'image'})`);
                let mediaError = null;
                try {
                    let mediaBuffer;
                    let ext;
                    const localFile = (0, uploads_dir_1.readLocalUploadFile)(mediaUrl);
                    if (localFile) {
                        mediaBuffer = localFile;
                        ext = (0, x_publish_helpers_1.resolveMediaExtension)(mediaUrl, '', isVideo);
                        this._logger.log(`Read local file from disk (${mediaBuffer.byteLength} bytes)`);
                    }
                    else {
                        const mediaResp = await fetch(mediaUrl, {
                            headers: { 'ngrok-skip-browser-warning': 'skip' },
                        });
                        if (!mediaResp.ok) {
                            throw new Error(`HTTP ${mediaResp.status} fetching ${mediaUrl}`);
                        }
                        mediaBuffer = Buffer.from(await mediaResp.arrayBuffer());
                        const contentType = mediaResp.headers.get('content-type') || '';
                        ext = (0, x_publish_helpers_1.resolveMediaExtension)(mediaUrl, contentType, isVideo);
                        this._logger.log(`Downloaded media via HTTP (${mediaBuffer.byteLength} bytes)`);
                    }
                    mediaBytes = mediaBuffer.byteLength;
                    const tmpDir = os.tmpdir();
                    const tmpPath = path.join(tmpDir, `tweet-media-${Date.now()}.${ext}`);
                    fs.writeFileSync(tmpPath, mediaBuffer);
                    this._logger.log(`Media saved to temp file: ${tmpPath} (${mediaBuffer.byteLength} bytes)`);
                    const fileInputSelectors = [
                        'input[type="file"][accept*="image"]',
                        'input[type="file"][accept*="video"]',
                        'input[type="file"][accept*="*"]',
                        'input[type="file"]',
                    ];
                    let fileInput = null;
                    let usedSelector = '';
                    for (const selector of fileInputSelectors) {
                        fileInput = await this._navSafeQuery(page, selector);
                        if (fileInput) {
                            usedSelector = selector;
                            this._logger.log(`Found file input using selector: ${selector}`);
                            break;
                        }
                    }
                    if (!fileInput) {
                        this._logger.warn(`No file input found on x.com/compose/post. Tried ${fileInputSelectors.length} selectors. ` +
                            `Tweet will be posted as text-only.`);
                    }
                    else {
                        await fileInput.setInputFiles(tmpPath);
                        this._logger.log(`setInputFiles() called via selector: ${usedSelector}`);
                        try {
                            await page.waitForFunction(() => {
                                const imgs = Array.from(document.querySelectorAll('[data-testid="tweetPhoto"] img, [data-testid="attachments"] img'));
                                for (const img of imgs) {
                                    const el = img;
                                    if (el.naturalWidth && el.naturalWidth > 0)
                                        return true;
                                }
                                const videos = Array.from(document.querySelectorAll('[data-testid="attachments"] video'));
                                for (const v of videos) {
                                    const el = v;
                                    if (el.readyState >= 2)
                                        return true;
                                }
                                return false;
                            }, { timeout: 45000 });
                            imageAttached = true;
                            this._logger.log('Media attached successfully (preview rendered + loaded)');
                        }
                        catch (_m) {
                            this._logger.warn('Attachment preview did not render within 45s — X may not have accepted the media. Continuing text-only.');
                        }
                    }
                    try {
                        fs.unlinkSync(tmpPath);
                    }
                    catch (_o) { }
                }
                catch (e) {
                    mediaError = e instanceof Error ? e.message : String(e);
                    this._logger.warn(`Media attachment failed: ${mediaError}. ` +
                        `Tweet will be posted as text-only.`);
                }
                if (imageAttached) {
                    const uploadWindowMs = (0, x_publish_helpers_1.sizeAwareUploadWindowMs)(mediaBytes);
                    const gateDeadline = Date.now() + uploadWindowMs;
                    this._logger.log(`Upload completion gate: waiting up to ${(uploadWindowMs / 1000).toFixed(0)}s for X's server-side upload to finish (${mediaBytes} bytes, window scales with size)`);
                    let gateState = (0, x_publish_helpers_1.classifyMediaUpload)(mediaUploadEvents);
                    while (gateState.state === 'in-flight' || gateState.state === 'not-started') {
                        if (Date.now() >= gateDeadline)
                            break;
                        await page.waitForTimeout(500);
                        gateState = (0, x_publish_helpers_1.classifyMediaUpload)(mediaUploadEvents);
                    }
                    if (gateState.state === 'failed') {
                        const reason = gateState.reason;
                        const summary = (0, x_publish_helpers_1.summarizeMediaPipeline)(mediaUploadEvents);
                        this._logger.error(`X media upload FAILED before submit — ${reason}. Pipeline: ${summary}`);
                        await this._dumpFailureDiagnostics(page, createTweetCaptureRef.current, false, mediaUploadEvents, { pageErrors, failedLoads });
                        throw new adapter_interface_1.PublishError('NETWORK', `X rejected the media upload before the tweet was submitted — ${reason}. No tweet was posted (safe to retry). Pipeline evidence: ${summary}`);
                    }
                    if (gateState.state === 'done') {
                        imageAttached = true;
                        this._logger.log(`Upload completion gate PASSED — X's server-side upload finished${gateState.mediaId ? ` (media_id ${gateState.mediaId})` : ''}; submitting`);
                    }
                    else {
                        if (mediaUploadEvents.length === 0) {
                            this._logger.warn(`Upload completion gate: NO media upload traffic observed within ${(uploadWindowMs / 1000).toFixed(0)}s — ` +
                                `either X finished the upload before the preview rendered, or MEDIA_UPLOAD_RE no longer matches X's upload path. ` +
                                `Proceeding to submit (falling back to the CreateTweet-based 45s check). If this warn repeats, update MEDIA_UPLOAD_RE in x-publish-helpers.ts.`);
                        }
                        else {
                            const summary = (0, x_publish_helpers_1.summarizeMediaPipeline)(mediaUploadEvents);
                            this._logger.error(`X media upload did not complete within ${(uploadWindowMs / 1000).toFixed(0)}s — still ${gateState.state}. Pipeline: ${summary}`);
                            await this._dumpFailureDiagnostics(page, createTweetCaptureRef.current, false, mediaUploadEvents, { pageErrors, failedLoads });
                            throw new adapter_interface_1.PublishError('NETWORK', `X's server-side media upload did not complete within ${(uploadWindowMs / 1000).toFixed(0)}s (${mediaBytes} bytes) — still ${gateState.state}. No tweet was posted (safe to retry). Pipeline evidence: ${summary}`);
                        }
                    }
                }
                else if (mediaError) {
                }
            }
            else {
                this._logger.log(`No media URL provided — posting text-only tweet`);
            }
            const submitStartedAt = Date.now();
            await this._submitTweet(page, () => createTweetRequestObservedRef.current);
            let posted = false;
            let duplicateError = false;
            let toastSeen = false;
            let tweetUrl = null;
            for (let i = 0; i < 45; i++) {
                await page.waitForTimeout(1000);
                const capture = createTweetCaptureRef.current;
                if (capture) {
                    const cls = (0, x_publish_helpers_1.classifyCreateTweetResponse)(capture.status, capture.body);
                    if (cls.accepted) {
                        posted = true;
                        if (cls.restId) {
                            tweetUrl = cls.screenName
                                ? `https://x.com/${cls.screenName}/status/${cls.restId}`
                                : `https://x.com/i/status/${cls.restId}`;
                        }
                        this._logger.log(`X CreateTweet API accepted the tweet` +
                            (tweetUrl ? ` — permalink ${tweetUrl}` : ' (permalink not in response)'));
                        break;
                    }
                    if (capture.status === 200) {
                        throw new adapter_interface_1.PublishError('NETWORK', cls.error || 'X CreateTweet returned HTTP 200 but rejected the tweet');
                    }
                }
                const state = await page
                    .evaluate(() => {
                    var _a;
                    const url = window.location.href;
                    const bodyText = ((_a = document.body) === null || _a === void 0 ? void 0 : _a.innerText) || '';
                    const editorEl = document.querySelector('[data-testid="tweetTextarea_0"]');
                    const hasToast = bodyText.includes('Your post was sent') ||
                        bodyText.includes('Your Post was sent') ||
                        bodyText.includes('Your post was sent.');
                    const hasDuplicateError = bodyText.includes('already said that') ||
                        bodyText.includes('Something went wrong');
                    const alerts = Array.from(document.querySelectorAll('[role="alert"]'))
                        .map((a) => (a.textContent || '').trim())
                        .filter(Boolean);
                    return {
                        url,
                        hasToast,
                        editorChars: ((editorEl === null || editorEl === void 0 ? void 0 : editorEl.textContent) || '').length,
                        hasDuplicateError,
                        alerts,
                        attachmentCount: document.querySelectorAll('[data-testid="attachments"]').length,
                        bodyTail: bodyText.slice(-300),
                    };
                })
                    .catch(() => null);
                if (!state)
                    continue;
                const diag = {
                    url: state.url,
                    editorChars: state.editorChars,
                    attachmentCount: state.attachmentCount,
                    alerts: state.alerts.slice(0, 3),
                    hasToast: state.hasToast,
                    bodyTail: state.bodyTail,
                };
                const submitState = (0, x_publish_helpers_1.classifySubmitState)(diag);
                if (submitState === 'rejected-duplicate' || state.hasDuplicateError) {
                    duplicateError = true;
                    break;
                }
                if (submitState === 'submitted') {
                    if (state.hasToast)
                        toastSeen = true;
                    if (/\/status\/\d+/.test(state.url)) {
                        tweetUrl = state.url;
                    }
                    posted = true;
                    break;
                }
                const noRequestTimeoutMs = imageAttached
                    ? (0, x_publish_helpers_1.sizeAwareUploadWindowMs)(mediaBytes)
                    : 30000;
                if (!createTweetRequestObservedRef.current &&
                    Date.now() - submitStartedAt > noRequestTimeoutMs) {
                    const pipelineState = imageAttached
                        ? (0, x_publish_helpers_1.classifyMediaUpload)(mediaUploadEvents)
                        : null;
                    const requestCount = pipelineState && pipelineState.state !== 'not-started'
                        ? pipelineState.requests
                        : 0;
                    const pipelineNote = pipelineState
                        ? `X's media pipeline was ${pipelineState.state} when the submit stalled (requests=${requestCount}). ${(0, x_publish_helpers_1.summarizeMediaPipeline)(mediaUploadEvents)}`
                        : 'no media attached (text-only tweet)';
                    this._logger.error(`Submit stalled — no CreateTweet request within ${(noRequestTimeoutMs / 1000).toFixed(0)}s. ${pipelineNote}`);
                    await this._dumpFailureDiagnostics(page, createTweetCaptureRef.current, toastSeen, imageAttached ? mediaUploadEvents : undefined);
                    throw new adapter_interface_1.PublishError('NETWORK', imageAttached
                        ? `X accepted the submit but never sent the CreateTweet request within ${(noRequestTimeoutMs / 1000).toFixed(0)}s. ${pipelineNote} No tweet was posted — retrying is safe (a retry appends an invisible dedupe suffix).`
                        : `X accepted the submit (the Post button showed the spinner) but never sent the CreateTweet request within 30s — X stalled. No tweet was posted — retrying is safe.`);
                }
            }
            if (duplicateError) {
                throw new adapter_interface_1.PublishError('VALIDATION', 'X rejected: "Whoops! You already said that." (duplicate tweet)');
            }
            if (posted || toastSeen) {
                if (tweetUrl && /\/status\/\d+/.test(tweetUrl)) {
                    const tweetId = ((_f = tweetUrl.match(/\/status\/(\d+)/)) === null || _f === void 0 ? void 0 : _f[1]) || 'ui-posted';
                    this._logger.log(`Tweet posted (API-confirmed permalink) — ${tweetUrl} (image attached: ${imageAttached ? 'yes' : 'no'}) — skipping profile verification (API is authoritative)`);
                    return {
                        id: tweetId,
                        url: tweetUrl,
                    };
                }
                const verified = await this._verifyTweetOnProfile(page, tweetText, createTweetCaptureRef.current);
                if (verified.url) {
                    tweetUrl = verified.url;
                }
                if (!verified.ok) {
                    throw new adapter_interface_1.PublishError('NETWORK', `X showed confirmation but the tweet could not be verified on the profile${verified.reason ? `: ${verified.reason}` : ''}. ` +
                        'The tweet may not have been posted — please verify your X account.');
                }
                const tweetId = ((_g = tweetUrl === null || tweetUrl === void 0 ? void 0 : tweetUrl.match(/\/status\/(\d+)/)) === null || _g === void 0 ? void 0 : _g[1]) || 'ui-posted';
                this._logger.log(`Tweet posted + verified on profile (image attached: ${imageAttached ? 'yes' : 'no'}) — permalink ${tweetUrl || 'not captured'}`);
                return {
                    id: tweetId,
                    url: tweetUrl || '',
                };
            }
            await this._dumpFailureDiagnostics(page, createTweetCaptureRef.current, toastSeen, imageAttached ? mediaUploadEvents : undefined);
            throw new adapter_interface_1.PublishError('NETWORK', toastSeen
                ? 'X showed the success toast ("Your post was sent") but the tweet could not be verified on your profile. The tweet may have been posted — please verify your X account.'
                : 'X did not confirm the tweet was published within 45s (no CreateTweet acceptance, no success toast, no permalink). The tweet may not have been posted — please verify your X account.');
        }
        catch (e) {
            if (e instanceof adapter_interface_1.PublishError)
                throw e;
            throw new adapter_interface_1.PublishError('NETWORK', `Playwright X publish failed: ${(e === null || e === void 0 ? void 0 : e.message) || String(e)}`);
        }
        finally {
            if (browser) {
                try {
                    await browser.close();
                }
                catch (_p) { }
            }
        }
    }
    async _submitTweet(page, isRequestObserved) {
        await page.waitForFunction(() => {
            const byTestid = document.querySelector('button[data-testid="tweetButton"]');
            if (byTestid)
                return !byTestid.disabled;
            const roots = [
                document.querySelector('[role="dialog"]'),
                document.body,
            ].filter(Boolean);
            for (const root of roots) {
                for (const b of Array.from(root.querySelectorAll('button'))) {
                    if ((b.textContent || '').trim() === 'Post') {
                        return !b.disabled;
                    }
                }
            }
            return false;
        }, { timeout: 45000 });
        const buttonDisabledNow = async () => {
            try {
                return await page.evaluate(() => {
                    const byTestid = document.querySelector('button[data-testid="tweetButton"]');
                    if (byTestid)
                        return byTestid.disabled;
                    const roots = [
                        document.querySelector('[role="dialog"]'),
                        document.body,
                    ].filter(Boolean);
                    for (const root of roots) {
                        for (const b of Array.from(root.querySelectorAll('button'))) {
                            if ((b.textContent || '').trim() === 'Post') {
                                return b.disabled;
                            }
                        }
                    }
                    return false;
                });
            }
            catch (_a) {
                return false;
            }
        };
        const findPostButtonHandle = async () => {
            const byTestid = await this._navSafeQuery(page, 'button[data-testid="tweetButton"]');
            if (byTestid)
                return byTestid;
            try {
                return await page.evaluateHandle(() => {
                    const roots = [
                        document.querySelector('[role="dialog"]'),
                        document.body,
                    ].filter(Boolean);
                    for (const root of roots) {
                        for (const btn of Array.from(root.querySelectorAll('button'))) {
                            const text = (btn.textContent || '').trim();
                            if (text === 'Post' && !btn.disabled) {
                                const rect = btn.getBoundingClientRect();
                                if (rect.width > 0 && rect.height > 0)
                                    return btn;
                            }
                        }
                    }
                    return null;
                });
            }
            catch (_a) {
                return null;
            }
        };
        for (let attempt = 1; attempt <= 3; attempt++) {
            const disabledBefore = await buttonDisabledNow();
            try {
                const editor = await this._navSafeQuery(page, '[data-testid="tweetTextarea_0"], div[role="textbox"][data-testid="tweetTextarea"], div[role="textbox"][contenteditable="true"]');
                if (editor) {
                    await editor.click({ timeout: 3000 });
                    await page.waitForTimeout(150);
                    await page.keyboard.press('Control+Enter');
                }
            }
            catch (_a) { }
            let registered = false;
            for (let tick = 0; tick < 25; tick++) {
                await page.waitForTimeout(100);
                if (isRequestObserved()) {
                    registered = true;
                    break;
                }
                if (!disabledBefore && (await buttonDisabledNow())) {
                    registered = true;
                    break;
                }
            }
            if (registered) {
                if (attempt > 1) {
                    this._logger.log(`Submit registered on attempt ${attempt} (button enabled→disabled transition or CreateTweet observed)`);
                }
                return;
            }
            this._logger.warn(`Submit attempt ${attempt}: editor Ctrl+Enter did not register (button did not transition enabled→disabled) — force-clicking Post button`);
            const disabledBeforeForce = await buttonDisabledNow();
            try {
                const postButton = await findPostButtonHandle();
                if (postButton) {
                    await postButton.click({ force: true, timeout: 3000 });
                }
            }
            catch (_b) { }
            try {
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
                    if (!btn)
                        return;
                    btn.click();
                    btn.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
                });
            }
            catch (_c) { }
            for (let tick = 0; tick < 25; tick++) {
                await page.waitForTimeout(100);
                if (isRequestObserved()) {
                    registered = true;
                    break;
                }
                if (!disabledBeforeForce && (await buttonDisabledNow())) {
                    registered = true;
                    break;
                }
            }
            if (registered) {
                this._logger.log(`Submit registered on attempt ${attempt} (via force-click)`);
                return;
            }
        }
        this._logger.warn('All 3 submit attempts failed to register the submit — the caller will fail with a 30s timeout');
    }
    async _verifyTweetOnProfile(page, tweetText, capture) {
        var _a;
        const visiblePrefix = tweetText
            .replace(/\u200b/g, '')
            .trim()
            .slice(0, 30)
            .toLowerCase();
        if (visiblePrefix.length === 0) {
            return { ok: false, reason: 'empty tweet text prefix' };
        }
        let screenName;
        if (capture === null || capture === void 0 ? void 0 : capture.body) {
            screenName = (_a = capture.body.match(/"screen_name":"([^"]+)"/)) === null || _a === void 0 ? void 0 : _a[1];
        }
        try {
            if (screenName) {
                await page.goto(`https://x.com/${screenName}`, {
                    waitUntil: 'domcontentloaded',
                    timeout: 30000,
                });
                await page.waitForTimeout(4000);
            }
            else {
                let navigated = false;
                try {
                    const profileLinkSelectors = [
                        'a[href^="/"][role="link"][aria-label*="Profile"]',
                        'a[data-testid="AppTabBar_Profile_Link"]',
                        'a[role="link"][href*="/"][aria-label]',
                    ];
                    for (const sel of profileLinkSelectors) {
                        const link = await page.$(sel).catch(() => null);
                        if (link) {
                            const href = await link
                                .getAttribute('href')
                                .catch(() => null);
                            if (href && /^\/[^/]+$/.test(href)) {
                                await page.goto(`https://x.com${href}`, {
                                    waitUntil: 'domcontentloaded',
                                    timeout: 30000,
                                });
                                await page.waitForTimeout(4000);
                                navigated = true;
                                break;
                            }
                        }
                    }
                }
                catch (_b) { }
                if (!navigated) {
                    await page.waitForTimeout(4000);
                }
            }
            const found = await page.waitForFunction((prefix) => {
                const bodies = Array.from(document.querySelectorAll('[data-testid="tweetText"], [data-testid="tweetTextarea_0"]'));
                for (const b of bodies) {
                    const txt = (b.textContent || '').replace(/\u200b/g, '').trim().toLowerCase();
                    if (txt.includes(prefix))
                        return true;
                }
                const articles = Array.from(document.querySelectorAll('[data-testid="primaryColumn"] article, [data-testid="cellInnerDiv"] article'));
                for (const a of articles) {
                    const txt = (a.textContent || '').replace(/\u200b/g, '').trim().toLowerCase();
                    if (txt.includes(prefix))
                        return true;
                }
                return false;
            }, visiblePrefix, { timeout: 25000 }).catch(() => null);
            if (found) {
                const permalink = await page.evaluate((prefix) => {
                    const bodies = Array.from(document.querySelectorAll('[data-testid="tweetText"], [data-testid="tweetTextarea_0"]'));
                    for (const b of bodies) {
                        const txt = (b.textContent || '').replace(/\u200b/g, '').trim().toLowerCase();
                        if (txt.includes(prefix)) {
                            const article = b.closest('article');
                            const link = article === null || article === void 0 ? void 0 : article.querySelector('a[href*="/status/"]');
                            if (link)
                                return link.href;
                        }
                    }
                    const articles = Array.from(document.querySelectorAll('[data-testid="primaryColumn"] article, [data-testid="cellInnerDiv"] article'));
                    for (const a of articles) {
                        const txt = (a.textContent || '').replace(/\u200b/g, '').trim().toLowerCase();
                        if (txt.includes(prefix)) {
                            const link = a.querySelector('a[href*="/status/"]');
                            if (link)
                                return link.href;
                        }
                    }
                    return null;
                }, visiblePrefix).catch(() => null);
                return { ok: true, url: permalink || undefined };
            }
            return { ok: false, reason: 'tweet not visible on profile within 25s' };
        }
        catch (e) {
            return {
                ok: false,
                reason: `profile verification error: ${(e === null || e === void 0 ? void 0 : e.message) || String(e)}`,
            };
        }
    }
    async _navSafeQuery(page, selector, attempts = 3) {
        for (let i = 1; i <= attempts; i++) {
            try {
                return await page.$(selector);
            }
            catch (e) {
                const msg = String((e === null || e === void 0 ? void 0 : e.message) || e);
                const transientNav = /Execution context was destroyed|most likely because of a navigation|Target page, context or browser has been closed|Page crashed|Navigating frame.*detached/i.test(msg);
                if (!transientNav || i === attempts)
                    throw e;
                this._logger.warn(`_navSafeQuery(${selector}) hit a transient navigation on attempt ${i}/${attempts} — retrying in 750ms`);
                await page.waitForTimeout(750).catch(() => undefined);
            }
        }
        return null;
    }
    _readMediaForApi(formatted) {
        var _a, _b, _c;
        try {
            const opts = ((_a = formatted.options) !== null && _a !== void 0 ? _a : {});
            const mediaUrl = opts.imageUrl || opts.videoUrl || formatted.mediaUrl;
            if (!mediaUrl)
                return null;
            const local = (0, uploads_dir_1.readLocalUploadFile)(mediaUrl);
            if (local) {
                const ext = (_c = (_b = mediaUrl.split(/[?#]/)[0].split('.').pop()) === null || _b === void 0 ? void 0 : _b.toLowerCase()) !== null && _c !== void 0 ? _c : '';
                const mimeType = ext === 'mp4' ? 'video/mp4'
                    : ext === 'mov' ? 'video/quicktime'
                        : ext === 'webm' ? 'video/webm'
                            : ext === 'gif' ? 'image/gif'
                                : ext === 'png' ? 'image/png'
                                    : ext === 'webp' ? 'image/webp'
                                        : 'image/jpeg';
                return { buffer: local, mimeType };
            }
            return null;
        }
        catch (_d) {
            return null;
        }
    }
    async _classifySession(page) {
        try {
            await page.goto('https://x.com/home', {
                waitUntil: 'domcontentloaded',
                timeout: 30000,
            });
        }
        catch (_a) {
            return 'ambiguous';
        }
        try {
            const state = await page.evaluate(() => {
                var _a;
                const bodyText = (((_a = document.body) === null || _a === void 0 ? void 0 : _a.innerText) || '').slice(0, 3000);
                return {
                    title: document.title,
                    loginForm: !!document.querySelector('input[autocomplete="username"]') ||
                        !!document.querySelector('input[name="text"][type="text"]') ||
                        !!document.querySelector('form input[type="text"]'),
                    signInCta: /Log in to X|Sign in to X|Join X today|Sign up now/i.test(bodyText),
                    signedInMarker: !!document.querySelector('[data-testid="AppTabBar_Profile_Link"]') ||
                        !!document.querySelector('[data-testid="SideNav_AccountSwitcher_Button"]') ||
                        !!document.querySelector('[data-loggedin="true"]'),
                };
            });
            if (state.loginForm || state.signInCta) {
                return 'loggedOut';
            }
            if (/^Home\s*\/\s*X/i.test(state.title) || state.signedInMarker) {
                return 'alive';
            }
            return 'ambiguous';
        }
        catch (_b) {
            return 'ambiguous';
        }
    }
    _installCapture(page, mediaUploadEvents, captureT0, createTweetCaptureRef, createTweetRequestObservedRef = { current: false }, diagRefs) {
        try {
            if (diagRefs === null || diagRefs === void 0 ? void 0 : diagRefs.pageErrors) {
                page.on('pageerror', (err) => {
                    try {
                        diagRefs.pageErrors.push(String((err === null || err === void 0 ? void 0 : err.message) || err).slice(0, 300));
                    }
                    catch (_a) { }
                });
                page.on('console', (msg) => {
                    var _a;
                    try {
                        if ((msg === null || msg === void 0 ? void 0 : msg.type()) === 'error') {
                            const text = (((_a = msg.text) === null || _a === void 0 ? void 0 : _a.call(msg)) || '').slice(0, 300);
                            if (text)
                                diagRefs.pageErrors.push(`console.error: ${text}`);
                        }
                    }
                    catch (_b) { }
                });
            }
            if (diagRefs === null || diagRefs === void 0 ? void 0 : diagRefs.failedLoads) {
                page.on('requestfailed', (req) => {
                    var _a;
                    try {
                        diagRefs.failedLoads.push({
                            url: req.url().slice(0, 200),
                            status: ((_a = req.failure()) === null || _a === void 0 ? void 0 : _a.errorText) ? -1 : 0,
                        });
                    }
                    catch (_b) { }
                });
                page.on('response', (resp) => {
                    try {
                        const s = resp.status();
                        const u = resp.url() || '';
                        if (s >= 400 && !/\.x\.com\/(compose|home)/.test(u)) {
                            diagRefs.failedLoads.push({ url: u.slice(0, 200), status: s });
                        }
                    }
                    catch (_a) { }
                });
            }
            page.on('request', (req) => {
                try {
                    const url = req.url();
                    if (x_publish_helpers_1.CREATE_TWEET_RE.test(url)) {
                        if (!createTweetRequestObservedRef.current) {
                            createTweetRequestObservedRef.current = true;
                            this._logger.log('CreateTweet request observed — submit reached X');
                        }
                        return;
                    }
                    if (x_publish_helpers_1.MEDIA_UPLOAD_RE.test(url)) {
                        mediaUploadEvents.push({
                            ts: Date.now() - captureT0,
                            kind: 'request',
                            method: req.method(),
                            url,
                        });
                    }
                }
                catch (_a) { }
            });
            page.on('response', (resp) => {
                var _a, _b;
                try {
                    const url = resp.url();
                    if (x_publish_helpers_1.CREATE_TWEET_RE.test(url)) {
                        const status = resp.status();
                        resp
                            .text()
                            .then((body) => {
                            createTweetCaptureRef.current = { status, body: (body || '').slice(0, 8000) };
                        })
                            .catch(() => {
                            createTweetCaptureRef.current = { status, body: null };
                        });
                        return;
                    }
                    if (x_publish_helpers_1.MEDIA_UPLOAD_RE.test(url)) {
                        const status = resp.status();
                        const evt = {
                            ts: Date.now() - captureT0,
                            kind: 'response',
                            method: ((_b = (_a = resp.request()) === null || _a === void 0 ? void 0 : _a.method) === null || _b === void 0 ? void 0 : _b.call(_a)) || 'GET',
                            url,
                            status,
                        };
                        mediaUploadEvents.push(evt);
                        try {
                            resp
                                .text()
                                .then((body) => {
                                evt.body = (body || '').slice(0, 500) || undefined;
                            })
                                .catch(() => { });
                        }
                        catch (_c) { }
                    }
                }
                catch (_d) { }
            });
        }
        catch (_a) { }
    }
    async _dumpFailureDiagnostics(page, capture, toastSeen, mediaUploadEvents, diagRefs) {
        var _a, _b;
        try {
            let apiDetail = '';
            if (capture) {
                const cls = (0, x_publish_helpers_1.classifyCreateTweetResponse)(capture.status, capture.body);
                apiDetail =
                    ` | X CreateTweet API HTTP ${capture.status}` +
                        (cls.accepted ? ' (accepted — should not reach failure path)' : ` — ${cls.error || 'rejected'}`);
            }
            let pipelineDetail = '';
            if (mediaUploadEvents) {
                const state = (0, x_publish_helpers_1.classifyMediaUpload)(mediaUploadEvents);
                pipelineDetail =
                    ` | media pipeline ${state.state}${state.state === 'failed' ? ` (${state.reason})` : ''}: ` +
                        (0, x_publish_helpers_1.summarizeMediaPipeline)(mediaUploadEvents);
            }
            const diag = await page
                .evaluate(() => {
                var _a;
                const editor = document.querySelector('[data-testid="tweetTextarea_0"]');
                const alerts = Array.from(document.querySelectorAll('[role="alert"]'))
                    .map((a) => (a.textContent || '').trim())
                    .filter(Boolean);
                const testidCount = document.querySelectorAll('[data-testid]').length;
                const dialogCount = document.querySelectorAll('[role="dialog"]').length;
                const reactRootChildren = document.getElementById('react-root')
                    ? document.getElementById('react-root').children.length
                    : -1;
                const scriptCount = document.scripts.length;
                const anyTextbox = document.querySelector('div[contenteditable="true"], [role="textbox"]');
                return {
                    url: window.location.href,
                    editorChars: ((editor === null || editor === void 0 ? void 0 : editor.textContent) || '').length,
                    attachmentCount: document.querySelectorAll('[data-testid="attachments"]').length,
                    alerts: alerts.slice(0, 3),
                    bodyTail: (((_a = document.body) === null || _a === void 0 ? void 0 : _a.innerText) || '').slice(-300),
                    testidCount,
                    dialogCount,
                    reactRootChildren,
                    scriptCount,
                    anyTextboxSelector: anyTextbox
                        ? (anyTextbox.getAttribute('data-testid') ||
                            anyTextbox.getAttribute('aria-label') ||
                            'unnamed textbox present')
                        : null,
                    title: document.title,
                };
            })
                .catch(() => null);
            this._logger.warn(`X publish failed${toastSeen ? ' (after toast)' : ''} — diagnostics: ${diag ? JSON.stringify(diag) : 'page unavailable'}${pipelineDetail}${apiDetail}` +
                `${((_a = diagRefs === null || diagRefs === void 0 ? void 0 : diagRefs.pageErrors) === null || _a === void 0 ? void 0 : _a.length) ? ` | pageErrors(${diagRefs.pageErrors.length}): ${JSON.stringify(diagRefs.pageErrors.slice(0, 5))}` : ''}` +
                `${((_b = diagRefs === null || diagRefs === void 0 ? void 0 : diagRefs.failedLoads) === null || _b === void 0 ? void 0 : _b.length) ? ` | failedLoads(${diagRefs.failedLoads.length}): ${JSON.stringify(diagRefs.failedLoads.slice(0, 10))}` : ''}`);
            try {
                await page.screenshot({ path: `/tmp/x-publish-failure-${Date.now()}.png` });
            }
            catch (_c) { }
        }
        catch (_d) {
        }
    }
};
exports.XCookieAdapter = XCookieAdapter;
exports.XCookieAdapter = XCookieAdapter = tslib_1.__decorate([
    (0, common_1.Injectable)()
], XCookieAdapter);
//# sourceMappingURL=x-cookie.adapter.js.map