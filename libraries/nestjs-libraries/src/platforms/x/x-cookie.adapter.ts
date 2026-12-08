// /home/z/my-project/NetAmplify/libraries/nestjs-libraries/src/platforms/x/x-cookie.adapter.ts
// NetAmplify — X (Twitter) cookie-based adapter.
//
// Uses Playwright (real headless Chromium) to post tweets via X's UI.
// This bypasses X's WAF which blocks all API calls from Node.js (even
// with valid cookies). The UI approach fills the compose form and
// clicks the Post button — exactly what a real human does.
//
// Required user-supplied credentials (extracted from x.com cookies):
//   - authToken: the `auth_token` cookie (long-lived, ~1 year)
//   - ct0:        the `ct0` cookie (CSRF token, rotates per session)
//
// RELIABILITY MODEL (v2 — fixes the v1 false-positive silent-rejection bug):
//   1. buildTweetText + appendDedupeSuffix  — on retry (attempt ≥ 1) we
//      append an invisible zero-width token so X's anti-duplicate filter
//      sees a new tweet while the visible text is unchanged.
//   2. Attachment-ready gate                 — we wait for the Post button
//      to be enabled AND for the attachment preview to have rendered
//      (img.naturalWidth>0 or video.readyState≥2) before clicking.
//   3. Multi-attempt submit with editor focus — we click the Post button,
//      then verify X actually sent the CreateTweet request. If it did not,
//      we FOCUS THE EDITOR (X's Ctrl+Enter shortcut only submits when the
//      editor has focus — the v1 fallback pressed it while focus was on the
//      button, so it was a no-op) and retry up to 3 times.
//   4. CreateTweet-request observation       — the definitive proof the
//      submit reached X. We wait up to 30s for the request; if it never
//      fires, only then do we fail. This replaces v1's 3-second
//      silent-rejection heuristic, which threw false-positives during X's
//      legitimate 3-8s chunked-media finalization window.
//   5. Strict CreateTweet classification     — HTTP 200 alone is NOT
//      success. X returns 200 with an `errors` array when it rejects a
//      tweet. We only accept when the response has a `rest_id` AND no errors.
//   6. Profile verification                  — even when the success toast
//      fires, we navigate to the author's profile and confirm the tweet is
//      actually visible before reporting success.

import { Injectable, Logger } from '@nestjs/common';
import type {
  PlatformAdapter,
  PlatformIdentity,
  AdapterCredentials,
  FormattedPost,
  PublishResult,
} from '../adapter.interface';
import { PublishError } from '../adapter.interface';
import type { Platform } from '@prisma/client';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { ensureChromiumAvailable, findChromiumBinary } from './chromium-binary';
import { isVideoMedia, readLocalUploadFile } from '../../services/uploads-dir';
import {
  buildTweetText,
  appendDedupeSuffix,
  resolveMediaExtension,
  classifyCreateTweetResponse,
  classifySubmitState,
  MAX_TWEET_LENGTH,
  CREATE_TWEET_RE,
  type CreateTweetClassification,
  type ComposeDiagnostics,
  type SubmitState,
} from './x-publish-helpers';

export interface XCookieCredentials extends AdapterCredentials {
  authToken: string;
  ct0: string;
}

/** Internal options read from FormattedPost.options. */
interface XPublishOptions {
  imageUrl?: string;
  /** Retry attempt number injected by the worker (0 = first try). */
  __xAttempt?: number;
}

/**
 * Find an available Chromium binary on the system.
 * Searches Playwright cache + system-installed browsers.
 *
 * @deprecated Use {@link ensureChromiumAvailable} from `./chromium-binary` —
 *   it also auto-installs when nothing is found. This re-export is kept only
 *   for backward compatibility with any external callers.
 */
export { findChromiumBinary };

@Injectable()
export class XCookieAdapter implements PlatformAdapter {
  private readonly _logger = new Logger('XCookieAdapter');
  readonly platform: Platform = 'TWITTER_COOKIE';
  readonly name = 'X (Twitter)';
  readonly toolTip = 'Log in to X (Twitter) — we auto-capture your session securely';
  readonly kind = 'SIMPLE' as const;

  configured(): boolean {
    return true;
  }

  async validateCredentials(
    input: Record<string, string>
  ): Promise<{ identity: PlatformIdentity; credentials: XCookieCredentials }> {
    const authToken = input.authToken;
    const ct0 = input.ct0;

    if (!authToken || typeof authToken !== 'string') {
      throw new PublishError('VALIDATION', 'auth_token cookie is required');
    }
    if (!ct0 || typeof ct0 !== 'string') {
      throw new PublishError('VALIDATION', 'ct0 cookie is required');
    }
    if (!/^[a-f0-9]{40}$/i.test(authToken)) {
      throw new PublishError('VALIDATION', 'auth_token must be a 40-char hex string');
    }
    if (!/^[a-f0-9]{32,}$/i.test(ct0)) {
      throw new PublishError('VALIDATION', 'ct0 must be at least 32 hex chars');
    }

    // Skip API validation — we trust the cookies because the user just
    // logged in to get them. API validation fails due to TLS fingerprint.
    // The Playwright publish flow will verify the cookies work at publish time.
    return {
      identity: {
        id: authToken.substring(0, 16),
        username: 'Connected via Cookie',
      },
      credentials: { authToken, ct0 },
    };
  }

  /**
   * Publish a tweet via the Playwright UI approach. See the file header for
   * the full reliability model.
   */
  async publish(
    credentials: AdapterCredentials,
    formatted: FormattedPost,
  ): Promise<PublishResult> {
    const creds = credentials as XCookieCredentials;
    if (!creds.authToken || !creds.ct0) {
      throw new PublishError('AUTH', 'X cookie credentials missing — user must reconnect');
    }

    // Parse X-specific options injected by the worker.
    const opts = (formatted.options ?? {}) as XPublishOptions;
    const attempt = Number.isInteger(opts.__xAttempt) ? (opts.__xAttempt as number) : 0;

    // Build tweet text (centralised) and apply a dedupe suffix on retry so
    // X's anti-duplicate filter does not silently reject the repost.
    const built = buildTweetText(formatted.body, formatted.url, formatted.hashtags);
    if (built.length === 0) {
      throw new PublishError('VALIDATION', 'Tweet text is empty after formatting');
    }
    if (built.length > MAX_TWEET_LENGTH) {
      throw new PublishError(
        'VALIDATION',
        `Tweet exceeds ${MAX_TWEET_LENGTH} chars (got ${built.length})`,
      );
    }
    const tweetText = appendDedupeSuffix(built.text, attempt, MAX_TWEET_LENGTH);
    if (attempt > 0) {
      this._logger.log(
        `Retry attempt ${attempt} — applied dedupe suffix (text length ${built.length} → ${tweetText.length})`,
      );
    }

    // Dynamic import Playwright.
    let chromium: any;
    try {
      const pw = await import('playwright');
      chromium = pw.chromium;
    } catch {
      throw new PublishError('NETWORK', 'Playwright is not installed. Run: pnpm --filter ./apps/backend exec playwright install chromium');
    }

    // Resolve a Chromium executable (scans cache + PATH, auto-installs if missing).
    let executablePath: string | undefined;
    try {
      executablePath = ensureChromiumAvailable(this._logger);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      throw new PublishError('NETWORK', msg);
    }
    let browser: any = null;

    try {
      browser = await chromium.launch({
        headless: true,
        ...(executablePath ? { executablePath } : {}),
        args: [
          '--disable-blink-features=AutomationControlled',
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
        ],
      });

      const context = await browser.newContext({
        userAgent:
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
          '(KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
        viewport: { width: 1366, height: 768 },
        locale: 'en-US',
      });

      // Anti-detection
      await context.addInitScript(() => {
        Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
        Object.defineProperty(navigator, 'platform', { get: () => 'Win32' });
        (window as any).chrome = { runtime: {}, loadTimes: () => {}, csi: () => {}, app: {} };
      });

      // Set X cookies
      await context.addCookies([
        {
          name: 'auth_token',
          value: creds.authToken,
          domain: '.x.com',
          path: '/',
          httpOnly: true,
          secure: true,
          sameSite: 'None' as const,
        },
        {
          name: 'ct0',
          value: creds.ct0,
          domain: '.x.com',
          path: '/',
          httpOnly: false,
          secure: true,
          sameSite: 'Lax' as const,
        },
      ]);

      const page = await context.newPage();

      // Navigate to compose page. 90s timeout — accounts for slow networks
      // where loading x.com (which downloads MBs of JS bundles) takes longer
      // than 30s.
      await page.goto('https://x.com/compose/post', {
        waitUntil: 'domcontentloaded',
        timeout: 90000,
      });
      await page.waitForTimeout(5000);

      // Check if redirected to login
      const currentUrl = page.url();
      if (currentUrl.includes('login') || currentUrl.includes('flow/login')) {
        throw new PublishError('AUTH', 'X session expired — cookies are invalid. Please reconnect.');
      }

      // Wait for the tweet text editor to appear.
      const editorSelector =
        '[data-testid="tweetTextarea_0"], div[role="textbox"][data-testid="tweetTextarea"]';
      let editor = await page.$(editorSelector);
      if (!editor) {
        try {
          await page.waitForSelector(editorSelector, { timeout: 30000 });
          editor = await page.$(editorSelector);
        } catch {
          throw new PublishError('NETWORK', 'Could not find tweet text editor on x.com/compose/post after 30s wait');
        }
      }
      if (!editor) {
        throw new PublishError('NETWORK', 'Tweet text editor found but null after wait');
      }

      // Type the tweet text with realistic delays
      await editor.click();
      await page.waitForTimeout(500);
      await page.keyboard.type(tweetText, { delay: 50 });
      await page.waitForTimeout(1000);

      // Verify the text actually landed in the editor.
      const textLanded = await page.evaluate((expected: string) => {
        const el = document.querySelector('[data-testid="tweetTextarea_0"], div[role="textbox"][data-testid="tweetTextarea"]');
        if (!el) return false;
        const got = (el.textContent || '').trim();
        if (got.length === 0) return false;
        // The editor text should start with the same visible prefix as what we
        // typed (the dedupe suffix is invisible but still in textContent).
        const expectedPrefix = expected.split(/\s/)[0] || expected;
        return got.startsWith(expectedPrefix);
      }, tweetText);
      if (!textLanded) {
        throw new PublishError(
          'NETWORK',
          'Tweet text did not land in the X compose editor — the keystrokes went nowhere. Aborting before clicking Post.',
        );
      }

      // --- Attach media (if provided) ---
      const mediaUrl = opts.imageUrl;
      let imageAttached = false;
      let expectedAttachmentCount = 0;
      if (mediaUrl) {
        const isVideo = isVideoMedia(mediaUrl);
        this._logger.log(
          `Media URL provided, attempting to attach: ${mediaUrl} (type: ${isVideo ? 'video' : 'image'})`
        );
        try {
          let mediaBuffer: Buffer;
          let ext: string;
          const localFile = readLocalUploadFile(mediaUrl);
          if (localFile) {
            mediaBuffer = localFile;
            ext = resolveMediaExtension(mediaUrl, '', isVideo);
            this._logger.log(`Read local file from disk (${mediaBuffer.byteLength} bytes)`);
          } else {
            const mediaResp = await fetch(mediaUrl, {
              headers: { 'ngrok-skip-browser-warning': 'skip' },
            });
            if (!mediaResp.ok) {
              throw new Error(`HTTP ${mediaResp.status} fetching ${mediaUrl}`);
            }
            mediaBuffer = Buffer.from(await mediaResp.arrayBuffer());
            const contentType = mediaResp.headers.get('content-type') || '';
            ext = resolveMediaExtension(mediaUrl, contentType, isVideo);
            this._logger.log(`Downloaded media via HTTP (${mediaBuffer.byteLength} bytes)`);
          }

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
          let fileInput: any = null;
          let usedSelector = '';
          for (const selector of fileInputSelectors) {
            fileInput = await page.$(selector);
            if (fileInput) {
              usedSelector = selector;
              this._logger.log(`Found file input using selector: ${selector}`);
              break;
            }
          }

          if (!fileInput) {
            this._logger.warn(
              `No file input found on x.com/compose/post. Tried ${fileInputSelectors.length} selectors. ` +
                `Tweet will be posted as text-only.`,
            );
          } else {
            await fileInput.setInputFiles(tmpPath);
            this._logger.log(`setInputFiles() called via selector: ${usedSelector}`);
            // Wait for the attachment preview to FULLY render. The old code
            // waited for the [data-testid="attachments"] container to appear,
            // but X renders that container before the media is processed —
            // clicking Post in that window dropped the submission. We now
            // wait for the actual preview element (img or video) to be
            // loaded: img.naturalWidth>0 or video.readyState≥2.
            try {
              await page.waitForFunction(
                (): boolean => {
                  const imgs = Array.from(document.querySelectorAll('[data-testid="tweetPhoto"] img, [data-testid="attachments"] img'));
                  for (const img of imgs) {
                    const el = img as HTMLImageElement;
                    if (el.naturalWidth && el.naturalWidth > 0) return true;
                  }
                  const videos = Array.from(document.querySelectorAll('[data-testid="attachments"] video'));
                  for (const v of videos) {
                    const el = v as HTMLVideoElement;
                    if (el.readyState >= 2) return true;
                  }
                  return false;
                },
                { timeout: 45_000 },
              );
              // Extra settle beat for the upload pipeline to register the
              // attachment server-side (chunked upload → PROCESSING → DONE).
              await page.waitForTimeout(2000);
              imageAttached = true;
              expectedAttachmentCount = 1;
              this._logger.log('Media attached successfully (preview rendered + loaded)');
            } catch {
              this._logger.warn(
                'Attachment preview did not render within 45s — X may not have accepted the media. Continuing text-only.',
              );
            }
          }

          try { fs.unlinkSync(tmpPath); } catch { /* ignore */ }
        } catch (e) {
          this._logger.warn(
            `Media attachment failed: ${e instanceof Error ? e.message : String(e)}. ` +
              `Tweet will be posted as text-only.`,
          );
        }
      } else {
        this._logger.log(`No media URL provided — posting text-only tweet`);
      }

      // --- Network capture: X's GraphQL response is the definitive signal. ---
      // We track BOTH the outgoing request (proof the submit reached X) and
      // the response (proof X accepted it). The request observation is the key
      // fix: v1 waited only for the response, then ran a 3-second "silent
      // rejection" heuristic that fired false-positives during X's legitimate
      // 3-8s chunked-media finalization window (the request had not been sent
      // yet). v2 treats "no CreateTweet request within 30s" as the ONLY
      // submit-level failure trigger.
      const createTweetCaptureRef: { current: { status: number; body: string | null } | null } = {
        current: null,
      };
      let createTweetRequestObserved = false;
      let createTweetRequestObservedAt = 0;
      page.on('request', (req: any) => {
        try {
          if (CREATE_TWEET_RE.test(req.url())) {
            if (!createTweetRequestObserved) {
              createTweetRequestObserved = true;
              createTweetRequestObservedAt = Date.now();
              this._logger.log('CreateTweet request observed — submit reached X');
            }
          }
        } catch { /* ignore */ }
      });
      page.on('response', (resp: any) => {
        try {
          if (!CREATE_TWEET_RE.test(resp.url())) return;
          const status = resp.status();
          resp
            .text()
            .then((body: string) => {
              createTweetCaptureRef.current = { status, body: (body || '').slice(0, 8000) };
            })
            .catch(() => {
              createTweetCaptureRef.current = { status, body: null };
            });
        } catch { /* ignore */ }
      });

      // --- Submit the tweet (multi-attempt: click → focus-editor → Ctrl+Enter). ---
      // X's Ctrl+Enter shortcut only fires the submit handler when the editor
      // has focus. After a button click, focus is on the BUTTON, so v1's
      // Ctrl+Enter fallback was a no-op. v2 re-focuses the editor before
      // pressing Ctrl+Enter, and retries the whole sequence up to 3 times
      // until the CreateTweet request is observed.
      const submitStartedAt = Date.now();
      await this._submitTweet(page, () => createTweetRequestObserved);

      // --- Poll for confirmation. 45s hard timeout. ---
      // Proofs of success, in priority order:
      //   1. CreateTweet response classified as accepted (200 + rest_id + no errors)
      //   2. Success toast ("Your post was sent.")
      //   3. Navigation to a /status/{id} permalink
      // Failure triggers:
      //   - CreateTweet response classified as rejected (200 + errors, or non-200)
      //   - Explicit duplicate toast ("Whoops! You already said that.")
      //   - 30s elapsed with NO CreateTweet request observed (submit never reached X)
      //   - 45s overall hard timeout
      let posted = false;
      let duplicateError = false;
      let toastSeen = false;
      let tweetUrl: string | null = null;

      for (let i = 0; i < 45; i++) {
        await page.waitForTimeout(1000);

        // Authoritative: if we have a CreateTweet response, classify it
        // strictly. This is checked every tick so we exit the moment X
        // responds.
        const capture = createTweetCaptureRef.current;
        if (capture) {
          const cls = classifyCreateTweetResponse(capture.status, capture.body);
          if (cls.accepted) {
            posted = true;
            if (cls.restId) {
              tweetUrl = cls.screenName
                ? `https://x.com/${cls.screenName}/status/${cls.restId}`
                : `https://x.com/i/status/${cls.restId}`;
            }
            this._logger.log(
              `X CreateTweet API accepted the tweet` +
                (tweetUrl ? ` — permalink ${tweetUrl}` : ' (permalink not in response)'),
            );
            break;
          }
          if (capture.status === 200) {
            // 200 with errors / no rest_id → definitive rejection. Throw now
            // with the precise reason.
            throw new PublishError(
              'NETWORK',
              cls.error || 'X CreateTweet returned HTTP 200 but rejected the tweet',
            );
          }
          // Non-200 status: keep polling — X may retry the request itself,
          // and the UI toast may still fire on a soft-retry.
        }

        const state = await page
          .evaluate(() => {
            const url = window.location.href;
            const bodyText = document.body?.innerText || '';
            const editorEl = document.querySelector('[data-testid="tweetTextarea_0"]');
            const hasToast =
              bodyText.includes('Your post was sent') ||
              bodyText.includes('Your Post was sent') ||
              bodyText.includes('Your post was sent.');
            const hasDuplicateError =
              bodyText.includes('already said that') ||
              bodyText.includes('Something went wrong');
            const alerts = Array.from(document.querySelectorAll('[role="alert"]'))
              .map((a) => (a.textContent || '').trim())
              .filter(Boolean);
            return {
              url,
              hasToast,
              editorChars: (editorEl?.textContent || '').length,
              hasDuplicateError,
              alerts,
              attachmentCount: document.querySelectorAll('[data-testid="attachments"]').length,
              bodyTail: bodyText.slice(-300),
            };
          })
          .catch((): null => null);

        if (!state) continue;

        const diag: ComposeDiagnostics = {
          url: state.url,
          editorChars: state.editorChars,
          attachmentCount: state.attachmentCount,
          alerts: state.alerts.slice(0, 3),
          hasToast: state.hasToast,
          bodyTail: state.bodyTail,
        };
        const submitState = classifySubmitState(diag);

        if (submitState === 'rejected-duplicate' || state.hasDuplicateError) {
          duplicateError = true;
          break;
        }
        if (submitState === 'submitted') {
          if (state.hasToast) toastSeen = true;
          if (/\/status\/\d+/.test(state.url)) {
            tweetUrl = state.url;
          }
          posted = true;
          break;
        }

        // Hard failure: 30s elapsed and the CreateTweet request never fired.
        // The submit did not reach X — no point waiting longer.
        if (
          !createTweetRequestObserved &&
          Date.now() - submitStartedAt > 30_000
        ) {
          throw new PublishError(
            'NETWORK',
            'X did not send the CreateTweet request within 30s of clicking Post — the submission did not reach X. ' +
              'This is usually a stale compose session or a swallowed click. Please retry; if it persists, reconnect your X account.',
          );
        }
      }

      if (duplicateError) {
        throw new PublishError('VALIDATION', 'X rejected: "Whoops! You already said that." (duplicate tweet)');
      }

      // --- SUCCESS: verify on the profile before returning. ---
      // Even with a toast or a classified-accepted CreateTweet response, we
      // confirm the tweet is actually visible on the author's profile. This
      // closes the "toast fired but no permalink" trust gap.
      if (posted || toastSeen) {
        const verified = await this._verifyTweetOnProfile(page, tweetText, createTweetCaptureRef.current);
        if (verified.url) {
          tweetUrl = verified.url;
        }
        if (!verified.ok) {
          throw new PublishError(
            'NETWORK',
            `X showed confirmation but the tweet could not be verified on the profile${verified.reason ? `: ${verified.reason}` : ''}. ` +
              'The tweet may not have been posted — please verify your X account.',
          );
        }
        const tweetId = tweetUrl?.match(/\/status\/(\d+)/)?.[1] || 'ui-posted';
        this._logger.log(
          `Tweet posted + verified on profile (image attached: ${imageAttached ? 'yes' : 'no'}) — permalink ${tweetUrl || 'not captured'}`,
        );
        return {
          id: tweetId,
          url: tweetUrl || '',
        };
      }

      // --- FAILURE: dump diagnostics + screenshot, then throw. ---
      await this._dumpFailureDiagnostics(page, createTweetCaptureRef.current, toastSeen);
      throw new PublishError(
        'NETWORK',
        toastSeen
          ? 'X showed the success toast ("Your post was sent") but the tweet could not be verified on your profile. The tweet may have been posted — please verify your X account.'
          : 'X did not confirm the tweet was published within 45s (no CreateTweet acceptance, no success toast, no permalink). The tweet may not have been posted — please verify your X account.',
      );
    } catch (e) {
      if (e instanceof PublishError) throw e;
      throw new PublishError('NETWORK', `Playwright X publish failed: ${(e as Error)?.message || String(e)}`);
    } finally {
      if (browser) {
        try { await browser.close(); } catch { /* ignore */ }
      }
    }
  }

  /**
   * Submit the tweet with a multi-attempt strategy that guarantees the
   * CreateTweet request reaches X.
   *
   * Why this exists (the v1 bug): v1 clicked the Post button once, then fired
   * a Ctrl+Enter fallback if the button was still enabled. But after a button
   * click, focus is on the BUTTON — and X's Ctrl+Enter shortcut only submits
   * when the EDITOR has focus. So v1's fallback was a silent no-op. When the
   * click was swallowed (X's anti-bot heuristics occasionally drop the first
   * click on a fresh compose session), the tweet was never submitted and the
   * 3-second silent-rejection heuristic threw a false-positive.
   *
   * v2 strategy (up to 3 attempts):
   *   1. Wait for the Post button to be enabled (upload finalized).
   *   2. Click the Post button.
   *   3. Wait 1.5s and check whether the CreateTweet request fired. If yes,
   *      return — X is processing the submission.
   *   4. If no, FOCUS THE EDITOR (click it — this is the missing step), then
   *      press Ctrl+Enter (X's native submit shortcut now works because the
   *      editor has focus).
   *   5. Wait 1.5s and re-check. If still no CreateTweet request, repeat from
   *      step 2 (re-click the Post button) up to 3 attempts total.
   *
   * The caller passes a `isRequestObserved` thunk so this method can poll the
   * network-capture flag set by the page 'request' listener.
   *
   * Never throws on a swallowed click — the caller's confirmation poll is the
   * sole judge of success/failure. Only throws on a hard Playwright error
   * (button never appears).
   */
  private async _submitTweet(
    page: any,
    isRequestObserved: () => boolean,
  ): Promise<void> {
    // Wait for an enabled Post button (up to 45s — matches the upload gate).
    await page.waitForFunction(
      () => {
        const btn = document.querySelector('button[data-testid="tweetButton"]') as HTMLButtonElement | null;
        return !!btn && !btn.disabled;
      },
      { timeout: 45_000 },
    );

    for (let attempt = 1; attempt <= 3; attempt++) {
      // --- Step A: click the Post button. ---
      const postButton = await page.$('button[data-testid="tweetButton"]');
      if (postButton) {
        try {
          await postButton.click({ timeout: 5000 });
        } catch {
          // Fallback: dispatch a synthetic click via evaluate.
          await page.evaluate(() => {
            const btn = document.querySelector('button[data-testid="tweetButton"]') as HTMLButtonElement | null;
            if (btn) btn.click();
          });
        }
      }

      // --- Step B: wait 1.5s and check if the CreateTweet request fired. ---
      await page.waitForTimeout(1500);
      if (isRequestObserved()) {
        return; // submit reached X — the caller polls for the response.
      }

      this._logger.warn(
        `Submit attempt ${attempt}: Post button click did not fire CreateTweet — re-focusing editor and pressing Ctrl+Enter`,
      );

      // --- Step C: focus the editor, then press Ctrl+Enter (X's shortcut). ---
      // The editor must have focus for Ctrl+Enter to submit. After a button
      // click, focus is on the button — so we click the editor first.
      try {
        const editor = await page.$('[data-testid="tweetTextarea_0"], div[role="textbox"][data-testid="tweetTextarea"]');
        if (editor) {
          await editor.click({ timeout: 3000 });
          await page.waitForTimeout(200);
        }
      } catch { /* best-effort focus */ }
      await page.keyboard.press('Control+Enter');

      // --- Step D: wait 1.5s and re-check. ---
      await page.waitForTimeout(1500);
      if (isRequestObserved()) {
        this._logger.log(`Submit succeeded on attempt ${attempt} (via Ctrl+Enter fallback)`);
        return;
      }
    }

    // All 3 attempts failed to fire the CreateTweet request. Do NOT throw
    // here — the caller's 30s "no CreateTweet request" check will throw a
    // precise PublishError. This keeps the error message in one place.
    this._logger.warn(
      'All 3 submit attempts failed to fire the CreateTweet request — the caller will fail with a 30s timeout',
    );
  }

  /**
   * Verify the just-posted tweet is actually visible on the author's profile.
   *
   * Strategy:
   *   - If we captured a screenName from the CreateTweet response, navigate
   *     to https://x.com/<screenName>.
   *   - Otherwise, click the profile avatar/link in the X chrome to reach the
   *     author's profile (X always shows the logged-in user's avatar in the
   *     left rail). If that fails, fall back to /home and scan the timeline.
   *   - Wait for the first article in the primary column, then check whether
   *     any article's text starts with the first ~40 chars of the tweet body
   *     (the visible prefix, ignoring the invisible dedupe suffix).
   *   - 20s timeout — X's profile page renders the new tweet near-instantly
   *     for the author, so 20s is generous even on a slow network.
   *
   * Returns { ok: true, url? } on success, { ok: false, reason } on failure.
   * Never throws — a Playwright error here degrades to { ok: false } so the
   * caller can throw a single PublishError.
   */
  private async _verifyTweetOnProfile(
    page: any,
    tweetText: string,
    capture: { status: number; body: string | null } | null,
  ): Promise<{ ok: boolean; url?: string; reason?: string }> {
    // Derive the visible prefix we expect to find. We must strip the invisible
    // dedupe suffix (ZWSP) and any trailing URL/hashtags are still part of the
    // tweet — match on the first 40 chars of the visible body so a long URL
    // line does not defeat the comparison.
    const visiblePrefix = tweetText
      .replace(/\u200b/g, '')
      .trim()
      .slice(0, 40)
      .toLowerCase();
    if (visiblePrefix.length === 0) {
      return { ok: false, reason: 'empty tweet text prefix' };
    }

    // Determine where to look. If we have a screenName, go to the profile;
    // otherwise try to reach the profile via the X UI's avatar link.
    let screenName: string | undefined;
    if (capture?.body) {
      screenName = capture.body.match(/"screen_name":"([^"]+)"/)?.[1];
    }
    try {
      if (screenName) {
        await page.goto(`https://x.com/${screenName}`, {
          waitUntil: 'domcontentloaded',
          timeout: 30000,
        });
        await page.waitForTimeout(2500);
      } else {
        // No screen name from the API response. Try to click the logged-in
        // user's profile link in the left rail (X's "Profile" nav item). If
        // that fails, stay on the current page (X lands on /home after a
        // post) and scan the timeline.
        let navigated = false;
        try {
          // X's left rail has a link to the current user's profile. The exact
          // selector shifts across X deploys, so try a few. We only need ONE
          // to work — if all fail, we fall back to scanning the current page.
          const profileLinkSelectors = [
            'a[href^="/"][role="link"][aria-label*="Profile"]',
            'a[data-testid="AppTabBar_Profile_Link"]',
            'a[role="link"][href*="/"][aria-label]',
          ];
          for (const sel of profileLinkSelectors) {
            const link = await page.$(sel).catch((): null => null);
            if (link) {
              const href = await link
                .getAttribute('href')
                .catch((): null => null);
              if (href && /^\/[^/]+$/.test(href)) {
                await page.goto(`https://x.com${href}`, {
                  waitUntil: 'domcontentloaded',
                  timeout: 30000,
                });
                await page.waitForTimeout(2500);
                navigated = true;
                break;
              }
            }
          }
        } catch { /* best-effort navigation */ }
        if (!navigated) {
          // Stay on the current page (X lands on /home after a post) and
          // wait for the timeline to render.
          await page.waitForTimeout(2500);
        }
      }

      const found = await page.waitForFunction(
        (prefix: string): boolean => {
          const articles = Array.from(document.querySelectorAll('[data-testid="primaryColumn"] article, [data-testid="cellInnerDiv"] article'));
          for (const a of articles) {
            const txt = (a.textContent || '').replace(/\u200b/g, '').trim().toLowerCase();
            if (txt.startsWith(prefix)) return true;
          }
          return false;
        },
        visiblePrefix,
        { timeout: 20_000 },
      ).catch((): null => null);

      if (found) {
        // Capture the permalink of the matching article when possible.
        const permalink = await page.evaluate((prefix: string): string | null => {
          const articles = Array.from(document.querySelectorAll('[data-testid="primaryColumn"] article, [data-testid="cellInnerDiv"] article'));
          for (const a of articles) {
            const txt = (a.textContent || '').replace(/\u200b/g, '').trim().toLowerCase();
            if (txt.startsWith(prefix)) {
              const link = a.querySelector('a[href*="/status/"]') as HTMLAnchorElement | null;
              if (link) return link.href;
            }
          }
          return null;
        }, visiblePrefix).catch((): null => null);
        return { ok: true, url: permalink || undefined };
      }
      return { ok: false, reason: 'tweet not visible on profile within 20s' };
    } catch (e) {
      return {
        ok: false,
        reason: `profile verification error: ${(e as Error)?.message || String(e)}`,
      };
    }
  }

  /**
   * Dump full failure diagnostics to the log + a screenshot to /tmp, so the
   * user can see exactly why X rejected the tweet. Best-effort: every step is
   * wrapped so a Playwright failure here never masks the original error.
   */
  private async _dumpFailureDiagnostics(
    page: any,
    capture: { status: number; body: string | null } | null,
    toastSeen: boolean,
  ): Promise<void> {
    try {
      let apiDetail = '';
      if (capture) {
        const cls: CreateTweetClassification = classifyCreateTweetResponse(capture.status, capture.body);
        apiDetail =
          ` | X CreateTweet API HTTP ${capture.status}` +
          (cls.accepted ? ' (accepted — should not reach failure path)' : ` — ${cls.error || 'rejected'}`);
      }
      const diag = await page
        .evaluate(() => {
          const editor = document.querySelector('[data-testid="tweetTextarea_0"]');
          const alerts = Array.from(document.querySelectorAll('[role="alert"]'))
            .map((a) => (a.textContent || '').trim())
            .filter(Boolean);
          return {
            url: window.location.href,
            editorChars: (editor?.textContent || '').length,
            attachmentCount: document.querySelectorAll('[data-testid="attachments"]').length,
            alerts: alerts.slice(0, 3),
            bodyTail: (document.body?.innerText || '').slice(-300),
          };
        })
        .catch((): null => null);
      this._logger.warn(
        `X publish failed after confirmation poll (toastSeen=${toastSeen}) — diagnostics: ${
          diag ? JSON.stringify(diag) : 'page unavailable'
        }${apiDetail}`,
      );
      try {
        await page.screenshot({ path: `/tmp/x-publish-failure-${Date.now()}.png` });
      } catch { /* screenshot is best-effort */ }
    } catch {
      /* diagnostics are best-effort — never mask the original failure */
    }
  }
}
