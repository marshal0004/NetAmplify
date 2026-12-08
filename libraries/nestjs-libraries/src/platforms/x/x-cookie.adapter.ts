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
// RELIABILITY MODEL (the "sometimes posts, sometimes not" fix):
//   1. buildTweetText + appendDedupeSuffix  — on retry (attempt ≥ 1) we
//      append an invisible zero-width token so X's anti-duplicate filter
//      sees a new tweet while the visible text is unchanged. This was the
//      #1 cause of intermittent failure: retries sent the IDENTICAL body
//      and X silently rejected each one.
//   2. Attachment-ready gate                 — we wait for the Post button
//      to be enabled AND for the attachment preview to have rendered
//      (img.naturalWidth>0 or video.readyState≥2) before clicking. The old
//      code clicked while X's chunked upload was still in flight → X
//      dropped the submission.
//   3. Robust click + keyboard fallback     — after the click, if the
//      button is still enabled and the editor still holds text, we fire
//      Ctrl+Enter (X's native submit shortcut) as a fallback.
//   4. Strict CreateTweet classification     — HTTP 200 alone is NOT
//      success. X returns 200 with an `errors` array when it rejects a
//      tweet (duplicate, rate limit, account flag). We only accept when
//      the response has a `rest_id` AND no errors.
//   5. Silent-rejection detector             — when X swallows the click
//      (no CreateTweet request, dialog still open, editor still holds
//      text, no alert), we detect it within ~3s instead of waiting 45s.
//   6. Profile verification                  — even when the success toast
//      fires, we navigate to the author's profile and confirm the tweet
//      is actually visible before reporting success. Closes the "toast
//      fired but no permalink" trust gap.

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
  isSilentRejectionState,
  MAX_TWEET_LENGTH,
  CREATE_TWEET_RE,
  type CreateTweetClassification,
  type ComposeDiagnostics,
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
      const createTweetCaptureRef: { current: { status: number; body: string | null } | null } = {
        current: null,
      };
      let createTweetRequestObserved = false;
      page.on('request', (req: any) => {
        try {
          if (CREATE_TWEET_RE.test(req.url())) {
            createTweetRequestObserved = true;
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

      // --- Find and click the Post button (robust, with keyboard fallback). ---
      await this._clickPostButton(page);

      // --- Poll for confirmation. 45s total. ---
      // Two proofs of success: success toast, OR a /status/{id} permalink,
      // OR a CreateTweet GraphQL response classified as accepted.
      // We ALSO detect the silent-rejection signature (X swallowed the click)
      // and break early so the user does not wait 45s for a known failure.
      let posted = false;
      let duplicateError = false;
      let toastSeen = false;
      let tweetUrl: string | null = null;
      let silentRejectionTicks = 0;

      for (let i = 0; i < 45; i++) {
        await page.waitForTimeout(1000);

        // Authoritative: if we have a CreateTweet response, classify it
        // strictly. This is checked every tick so we exit the moment X
        // responds, instead of continuing to poll the UI.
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
          if (!cls.accepted && capture.status === 200) {
            // 200 with errors / no rest_id → definitive rejection. Do not
            // keep polling the UI; throw now with the precise reason.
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
            const editorExists = !!editorEl;
            const hasToast =
              bodyText.includes('Your post was sent') ||
              bodyText.includes('Your Post was sent') ||
              bodyText.includes('Your post was sent.');
            const urlChanged = !url.includes('/compose/post');
            const hasDuplicateError =
              bodyText.includes('already said that') ||
              bodyText.includes('Something went wrong');
            const alerts = Array.from(document.querySelectorAll('[role="alert"]'))
              .map((a) => (a.textContent || '').trim())
              .filter(Boolean);
            return {
              url,
              hasToast,
              editorExists,
              editorChars: (editorEl?.textContent || '').length,
              urlChanged,
              hasDuplicateError,
              alerts,
              attachmentCount: document.querySelectorAll('[data-testid="attachments"]').length,
            };
          })
          .catch((): null => null);

        if (!state) continue;

        if (/\/status\/\d+/.test(state.url)) {
          tweetUrl = state.url;
        }
        if (state.hasToast) toastSeen = true;
        if (state.hasDuplicateError) {
          duplicateError = true;
          break;
        }
        if (state.hasToast || tweetUrl) {
          posted = true;
          break;
        }

        // Silent-rejection detection: X swallowed the click. After 3
        // consecutive seconds of the signature AND no CreateTweet request
        // observed at all, fail fast — there is nothing more to wait for.
        const diag: ComposeDiagnostics = {
          url: state.url,
          editorChars: state.editorChars,
          attachmentCount: state.attachmentCount,
          alerts: state.alerts.slice(0, 3),
        };
        if (isSilentRejectionState(diag) && !createTweetRequestObserved) {
          silentRejectionTicks += 1;
          if (silentRejectionTicks >= 3) {
            throw new PublishError(
              'NETWORK',
              'X silently rejected the submission — the tweet remained in the compose editor with no error toast and no CreateTweet request was sent. ' +
                'This is X\'s soft duplicate-content or rate-limit rejection. The tweet was NOT posted.',
            );
          }
        } else {
          silentRejectionTicks = 0;
        }
      }

      if (duplicateError) {
        throw new PublishError('VALIDATION', 'X rejected: "Whoops! You already said that." (duplicate tweet)');
      }

      // --- SUCCESS: verify on the profile before returning. ---
      // Even with a toast or a classified-accepted CreateTweet response, we
      // confirm the tweet is actually visible on the author's profile. This
      // closes the "toast fired but no permalink" trust gap — if X toasted
      // but the tweet isn't on the profile, we report failure (no false
      // success that would mark the target SUCCESS while no tweet exists).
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
          : 'X did not confirm the tweet was published (no post permalink captured, no success toast, and no accepted CreateTweet response). The tweet may not have been posted — please verify your X account.',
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
   * Click the Post button robustly:
   *   1. Wait for the button to be enabled (X disables it while the upload
   *      is processing — the #1 click-race cause).
   *   2. Click it.
   *   3. Wait 500ms, then check: if the button is STILL enabled AND the
   *      editor still holds text, the click was swallowed — fall back to
   *      X's native Ctrl+Enter keyboard shortcut.
   *
   * Wrapped in try/catch so a Playwright hiccup degrades to a thrown
   * PublishError instead of a raw stack.
   */
  private async _clickPostButton(page: any): Promise<void> {
    try {
      // Wait for an enabled Post button (up to 45s — matches the upload gate).
      await page.waitForFunction(
        () => {
          const btn = document.querySelector('button[data-testid="tweetButton"]') as HTMLButtonElement | null;
          return !!btn && !btn.disabled;
        },
        { timeout: 45_000 },
      );
      const postButton = await page.$('button[data-testid="tweetButton"]');
      if (!postButton) {
        throw new PublishError('NETWORK', 'Could not find Post button on x.com/compose/post');
      }

      try {
        await postButton.click({ timeout: 5000 });
      } catch {
        await page.evaluate(() => {
          const btn = document.querySelector('button[data-testid="tweetButton"]') as HTMLButtonElement | null;
          if (btn) btn.click();
        });
      }
      await page.waitForTimeout(500);

      // Fallback: if the click did not register (button still enabled +
      // editor still has text), fire Ctrl+Enter — X's native submit shortcut.
      const stillPending = await page.evaluate(() => {
        const btn = document.querySelector('button[data-testid="tweetButton"]') as HTMLButtonElement | null;
        const editor = document.querySelector('[data-testid="tweetTextarea_0"]');
        return !!btn && !btn.disabled && !!(editor && (editor.textContent || '').trim().length > 0);
      });
      if (stillPending) {
        this._logger.warn('Post button click did not register — firing Ctrl+Enter fallback');
        await page.keyboard.press('Control+Enter');
        await page.waitForTimeout(500);
      }
    } catch (e) {
      if (e instanceof PublishError) throw e;
      throw new PublishError(
        'NETWORK',
        `Failed to click X Post button: ${(e as Error)?.message || String(e)}`,
      );
    }
  }

  /**
   * Verify the just-posted tweet is actually visible on the author's profile.
   *
   * Strategy:
   *   - If we captured a screenName from the CreateTweet response, navigate
   *     to https://x.com/<screenName>. Otherwise navigate to /home and look
   *     at the timeline.
   *   - Wait for the first article in the primary column, then check whether
   *     any article's text starts with the first ~40 chars of the tweet body
   *     (the visible prefix, ignoring the invisible dedupe suffix).
   *   - 15s timeout — X's profile page renders the new tweet near-instantly
   *     for the author, so 15s is generous.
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
    // otherwise stay on the current page (X lands on /home after a post).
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
        // No screen name — wait on the current page for the timeline to load.
        await page.waitForTimeout(2500);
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
        { timeout: 15_000 },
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
      return { ok: false, reason: 'tweet not visible on profile within 15s' };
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
