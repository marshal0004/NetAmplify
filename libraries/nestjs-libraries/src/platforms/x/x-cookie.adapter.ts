// /home/z/my-project/netamplify-app/libraries/nestjs-libraries/src/platforms/x/x-cookie.adapter.ts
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

export interface XCookieCredentials extends AdapterCredentials {
  authToken: string;
  ct0: string;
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
   * Publish a tweet via the Playwright UI approach.
   *
   * Instead of calling X's GraphQL API (which is blocked by WAF), we:
   *   1. Launch headless Chromium with the user's cookies set
   *   2. Navigate to https://x.com/compose/post
   *   3. Type the tweet text into the contenteditable editor
   *   4. Click the Post button
   *   5. Poll for success (URL change, toast, or editor cleared)
   *
   * This is the same approach Postiz uses — real browser, real TLS.
   */
  async publish(
    credentials: AdapterCredentials,
    formatted: FormattedPost
  ): Promise<PublishResult> {
    const creds = credentials as XCookieCredentials;
    if (!creds.authToken || !creds.ct0) {
      throw new PublishError('AUTH', 'X cookie credentials missing — user must reconnect');
    }

    // Build tweet text
    const tagsLine =
      formatted.hashtags && formatted.hashtags.length > 0
        ? `\n${formatted.hashtags.map((t) => `#${t}`).join(' ')}`
        : '';
    const urlLine = formatted.url ? `\n${formatted.url}` : '';
    const tweetText = `${formatted.body}${urlLine}${tagsLine}`.trim();

    if (tweetText.length === 0) {
      throw new PublishError('VALIDATION', 'Tweet text is empty after formatting');
    }
    if (tweetText.length > 280) {
      throw new PublishError('VALIDATION', `Tweet exceeds 280 chars (got ${tweetText.length})`);
    }

    // Dynamic import Playwright
    let chromium: any;
    try {
      const pw = await import('playwright');
      chromium = pw.chromium;
    } catch {
      throw new PublishError('NETWORK', 'Playwright is not installed. Run: pnpm --filter ./apps/backend exec playwright install chromium');
    }

    // Resolve a Chromium executable (scans cache + PATH, auto-installs if missing).
    // Passing executablePath makes launch resilient to a partial Playwright cache
    // (the #1 cause of "Executable doesn't exist" errors after pnpm install).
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

      // Navigate to compose page.
      // 90s timeout (was 30s) — accounts for slow networks where loading
      // x.com (which downloads MBs of JS bundles) takes longer than 30s.
      // With 30s, slow-network users see "page.goto: Timeout 30000ms exceeded"
      // before x.com even finishes loading.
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

      // Wait for the tweet text editor to appear (X's compose page loads
      // asynchronously — the editor may not be ready immediately).
      // 30s timeout for slow connections; was failing with immediate $() query.
      let editor = await page.$(
        '[data-testid="tweetTextarea_0"], div[role="textbox"][data-testid="tweetTextarea"]',
      );
      if (!editor) {
        // Retry with explicit wait
        try {
          await page.waitForSelector(
            '[data-testid="tweetTextarea_0"], div[role="textbox"][data-testid="tweetTextarea"]',
            { timeout: 30000 },
          );
          editor = await page.$(
            '[data-testid="tweetTextarea_0"], div[role="textbox"][data-testid="tweetTextarea"]',
          );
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

      // Verify the text actually landed in the editor. If focus was stolen
      // (cookie banner, login interstitial, slow hydration), the keystrokes
      // go nowhere — clicking Post would either be disabled or post an
      // empty tweet. Fail here with a clear message instead.
      const textLanded = await page.evaluate(() => {
        const el = document.querySelector('[data-testid="tweetTextarea_0"], div[role="textbox"][data-testid="tweetTextarea"]');
        return !!el && (el.textContent || '').trim().length > 0;
      });
      if (!textLanded) {
        throw new PublishError(
          'NETWORK',
          'Tweet text did not land in the X compose editor — the keystrokes went nowhere. Aborting before clicking Post.',
        );
      }

      // If an image URL is provided, download it and attach it to the tweet.
      //
      // X's compose page has a hidden <input type="file"> for image/video
      // uploads. We use Playwright's setInputFiles() to attach the image.
      //
      // X frequently changes the file input's `accept` attribute, so we try
      // multiple selectors in order. The first one that returns a non-null
      // element is used.
      //
      // Failures here are NOT silently swallowed — we log them clearly so the
      // user knows why their tweet went out as text-only. We do NOT throw,
      // because a text-only tweet is still a valid post (better than no post).
      const mediaUrl = formatted.options?.imageUrl as string | undefined;
      let imageAttached = false;
      if (mediaUrl) {
        const isVideo = isVideoMedia(mediaUrl);
        this._logger.log(
          `Media URL provided, attempting to attach: ${mediaUrl} (type: ${isVideo ? 'video' : 'image'})`
        );
        try {
          // Read the LOCAL file from disk FIRST — bypasses the ngrok/404/
          // interstitial roundtrip entirely (the backend fetching its own
          // ngrok URL was returning 404, and ngrok-free serves an HTML
          // "Visit Site" interstitial to non-browser User-Agents like Node
          // fetch). If the URL isn't a local /uploads/ URL (external CDN),
          // fall back to HTTP fetch with the ngrok-skip-browser-warning header.
          let mediaBuffer: Buffer;
          let ext: string;
          const localFile = readLocalUploadFile(mediaUrl);
          if (localFile) {
            mediaBuffer = localFile;
            ext = isVideo
              ? 'mp4'
              : (mediaUrl.match(/\.(png|gif|webp)$/i)?.[1] || 'jpg');
            this._logger.log(
              `Read local file from disk (${mediaBuffer.byteLength} bytes)`
            );
          } else {
            const mediaResp = await fetch(mediaUrl, {
              headers: { 'ngrok-skip-browser-warning': 'skip' },
            });
            if (!mediaResp.ok) {
              throw new Error(`HTTP ${mediaResp.status} fetching ${mediaUrl}`);
            }
            mediaBuffer = Buffer.from(await mediaResp.arrayBuffer());
            const contentType = mediaResp.headers.get('content-type') || '';
            ext = isVideo
              ? 'mp4'
              : contentType.includes('png') ? 'png'
              : contentType.includes('gif') ? 'gif'
              : contentType.includes('webp') ? 'webp'
              : 'jpg';
            this._logger.log(
              `Downloaded media via HTTP (${mediaBuffer.byteLength} bytes)`
            );
          }

          const tmpDir = os.tmpdir();
          const tmpPath = path.join(tmpDir, `tweet-media-${Date.now()}.${ext}`);
          fs.writeFileSync(tmpPath, mediaBuffer);
          this._logger.log(
            `Media saved to temp file: ${tmpPath} (${mediaBuffer.byteLength} bytes)`
          );

          // X's compose page has multiple file inputs. Try them in order:
          //   1. input[type="file"] with accept containing "image"
          //   2. input[type="file"] with accept containing "video"
          //   3. input[type="file"] with accept containing "*"
          //   4. Any input[type="file"] (last resort)
          //
          // The old code only tried #1, which often returns null because X
          // uses accept="image/*,video/*" (no "image" substring match in
          // some HTML attribute orderings).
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
                `Tweet will be posted as text-only.`
            );
          } else {
            await fileInput.setInputFiles(tmpPath);
            this._logger.log(`setInputFiles() called via selector: ${usedSelector}`);
            // Wait for X to actually attach the media. The old check polled
            // the Post button's disabled state — but with text already typed
            // the button is ALREADY enabled, so the poll exited after a single
            // 2s tick ("upload waited 2s") and Post was clicked while the
            // upload was still in flight → X silently dropped the submission
            // (no toast, no permalink, no error). Instead, wait for the
            // attachment preview thumbnail to render inside the compose
            // dialog — that only appears once X has processed the media.
            try {
              await page.waitForSelector('[data-testid="attachments"]', {
                timeout: 30_000,
              });
              // Give the thumbnail a beat to finish rendering/encoding.
              await page.waitForTimeout(1500);
              imageAttached = true;
              this._logger.log('Media attached successfully (attachment preview rendered)');
            } catch {
              // Preview never appeared — X did not accept the media. Keep
              // going text-only (same policy as a missing file input) but
              // say so loudly.
              this._logger.warn(
                'Attachment preview did not render within 30s — X may not have accepted the media. Continuing text-only.',
              );
            }
          }

          // Clean up temp file
          try { fs.unlinkSync(tmpPath); } catch { /* ignore */ }
        } catch (e) {
          this._logger.warn(
            `Media attachment failed: ${e instanceof Error ? e.message : String(e)}. ` +
              `Tweet will be posted as text-only.`
          );
        }
      } else {
        this._logger.log(`No media URL provided — posting text-only tweet`);
      }

      // --- Network capture: X's own GraphQL response is the definitive ---
      // --- signal of what happened to the submission.                  ---
      // The UI poll below only trusts a toast + permalink, which misses the
      // cases where X REJECTS the post at the API level (account flagged,
      // rate limit, duplicate, media processing failure) and just keeps the
      // compose dialog open with no visible error. Capturing the
      // CreateTweet/CreateNote response tells us exactly why.
      type XApiCapture = { status: number; body: string | null };
      // Holder object (not a bare `let`) — the value is assigned inside the
      // response closure, and TypeScript's control-flow analysis would
      // otherwise narrow the variable to `null` at every read site.
      const createTweetCaptureRef: { current: XApiCapture | null } = {
        current: null,
      };
      const CREATE_TWEET_RE = /\/(?:CreateTweet|CreateNote)(?:\?|$)/;
      page.on('response', (resp) => {
        try {
          if (!CREATE_TWEET_RE.test(resp.url())) return;
          const status = resp.status();
          resp
            .text()
            .then((body) => {
              createTweetCaptureRef.current = { status, body: (body || '').slice(0, 8000) };
            })
            .catch(() => {
              createTweetCaptureRef.current = { status, body: null };
            });
        } catch {
          /* ignore */
        }
      });

      // Find and click the Post button
      const postButton = await page.$('button[data-testid="tweetButton"]');
      if (!postButton) {
        throw new PublishError('NETWORK', 'Could not find Post button on x.com/compose/post');
      }

      const isDisabled = await postButton.isDisabled();
      if (isDisabled) {
        throw new PublishError('VALIDATION', 'Post button is disabled — tweet text was not entered properly');
      }

      // Click Post ONCE. The old code did a native click AND an unconditional
      // JS btn.click() right after — double-firing the button while X was
      // starting the submission.
      try {
        await postButton.click({ timeout: 5000 });
      } catch {
        // JS click fallback — only if the native click itself failed.
        await page.evaluate(() => {
          const btn = document.querySelector('button[data-testid="tweetButton"]') as HTMLButtonElement;
          if (btn) btn.click();
        });
      }

      // Poll for confirmation — 45s total. Only TWO signals are trustworthy
      // proof that a tweet was actually created: the "Your post was sent"
      // success toast, or the page URL becoming a real /status/{id} permalink.
      // X also closes the compose dialog, leaves /compose/post, empties the
      // editor, and shows the home timeline when it bounces the user to /home,
      // an interstitial, or a login/error page with NO tweet created — so those
      // signals alone are inconclusive and must NOT mark success (that was the
      // false-positive bug). Keep polling until a toast or permalink appears.
      let posted = false;
      let duplicateError = false;
      let toastSeen = false;
      // Capture the posted tweet's permalink (https://x.com/{handle}/status/{id})
      // whenever the page URL becomes one — this is the real "View Post" URL,
      // not the useless /home the old code returned. Tracked on every poll so
      // we catch it even if it appears a beat after the toast.
      let tweetUrl: string | null = null;
      for (let i = 0; i < 45; i++) {
        await page.waitForTimeout(1000);
        const state = await page.evaluate(() => {
          const url = window.location.href;
          const bodyText = document.body?.innerText || '';
          // Editor element — if gone or empty, the compose dialog closed
          const editor = document.querySelector('[data-testid="tweetTextarea_0"]');
          const editorExists = !!editor;
          const editorEmpty = editor ? editor.textContent?.trim() === '' : true;
          // Toast variants — X changes the text periodically
          const hasToast = bodyText.includes('Your post was sent') ||
            bodyText.includes('Your Post was sent') ||
            bodyText.includes('Your post was sent.') ||
            bodyText.includes('posted') && bodyText.includes('sent');
          // URL changed away from compose page
          const urlChanged = !url.includes('/compose/post');
          // Compose dialog gone (the textarea no longer exists on the page)
          const dialogGone = !editorExists;
          // Home feed elements appeared (timeline tweets)
          const hasTimeline = !!document.querySelector('[data-testid="primaryColumn"] article');
          // Duplicate detection
          const hasDuplicateError = bodyText.includes('already said that') ||
            bodyText.includes('Something went wrong');
          return { url, hasToast, editorEmpty, editorExists, urlChanged, dialogGone, hasTimeline, hasDuplicateError };
        });

        // Capture the permalink as soon as the URL becomes a tweet status URL.
        if (/\/status\/\d+/.test(state.url)) {
          tweetUrl = state.url;
        }
        if (state.hasToast) {
          toastSeen = true;
        }

        if (state.hasDuplicateError) {
          duplicateError = true;
          break;
        }
        // Real confirmation = success toast OR a captured /status/ permalink.
        // urlChanged / dialogGone / editorEmpty / hasTimeline are intentionally
        // excluded — they also fire on /home bounces and interstitials with no
        // tweet created, which was the false-positive bug.
        if (state.hasToast || tweetUrl) {
          posted = true;
          break;
        }
      }

      if (duplicateError) {
        throw new PublishError('VALIDATION', 'X rejected: "Whoops! You already said that." (duplicate tweet)');
      }

      // Authoritative check — X's GraphQL response beats any UI signal.
      // A HTTP 200 CreateTweet/CreateNote response containing a tweet
      // rest_id means the tweet EXISTS, even if the toast text changed
      // again or the /status/ navigation was slow and the 45s UI poll
      // missed both. Extract the real permalink straight from the JSON.
      if (!posted && createTweetCaptureRef.current) {
        const capture = createTweetCaptureRef.current;
        if (capture.status === 200 && capture.body) {
        try {
          const j = JSON.parse(capture.body) as {
            data?: {
              create_tweet?: { tweet_results?: { result?: { rest_id?: string; core?: { user_results?: { result?: { legacy?: { screen_name?: string } } } } } } };
              create_note?: { tweet_results?: { result?: { rest_id?: string; core?: { user_results?: { result?: { legacy?: { screen_name?: string } } } } } } };
            };
          };
          const result =
            j?.data?.create_tweet?.tweet_results?.result ??
            j?.data?.create_note?.tweet_results?.result;
          const restId = result?.rest_id;
          if (restId) {
            const screenName =
              result?.core?.user_results?.result?.legacy?.screen_name;
            tweetUrl = screenName
              ? `https://x.com/${screenName}/status/${restId}`
              : `https://x.com/i/status/${restId}`;
            posted = true;
            this._logger.log(
              `CreateTweet API returned 200 with tweet id ${restId} — treating as posted even though the UI poll missed the toast/permalink`,
            );
          }
          } catch {
            /* body wasn't the expected JSON shape — fall through to UI signals */
          }
        }
      }

      // SUCCESS requires a real /status/{id} permalink to return — that is the
      // only artifact we can safely surface as the post URL + tweet id. The old
      // code fell back to url:'https://x.com/home' + id:'ui-posted' whenever the
      // permalink was missing, which reported success for tweets that were
      // never created. That fallback is now removed.
      if (posted) {
        // The toast can fire a beat before the URL settles onto the /status/
        // permalink — give X ~2s to navigate, then re-read the page URL as a
        // last attempt to capture the real permalink.
        if (!tweetUrl) {
          for (let i = 0; i < 4; i++) {
            await page.waitForTimeout(500);
            const finalUrl = page.url();
            if (/\/status\/\d+/.test(finalUrl)) {
              tweetUrl = finalUrl;
              break;
            }
          }
        }
        if (tweetUrl) {
          // Extract the numeric tweet id from the permalink — real id, never
          // the old 'ui-posted' placeholder.
          const idMatch = tweetUrl.match(/\/status\/(\d+)/);
          const tweetId = idMatch ? idMatch[1] : '';
          this._logger.log(
            `Tweet posted successfully (image attached: ${imageAttached ? 'yes' : 'no'}) — permalink ${tweetUrl}`,
          );
          return {
            id: tweetId,
            url: tweetUrl,
          };
        }
        // Toast seen but no permalink captured — X confirmed the post but we
        // have no permalink to return. Cannot fall back to the placeholder
        // values, so drop through to the failure below (NETWORK → retry).
        this._logger.warn(
          'X showed the success toast but no tweet permalink was captured — ' +
            'returning failure to avoid a false-positive success.',
        );
      }

      // No real confirmation captured: either no toast AND no permalink, or the
      // toast fired but we could not capture a permalink. Either way we must NOT
      // report success. NETWORK class so the worker retries per existing policy.
      //
      // BEFORE failing, dump everything we know: X's API response (status +
      // error message from the JSON body), the compose dialog's live state,
      // and a screenshot to /tmp for manual inspection.
      {
        let apiDetail = '';
        const capture = createTweetCaptureRef.current;
        if (capture) {
          let apiError = '';
          if (capture.body) {
            try {
              const j = JSON.parse(capture.body) as {
                errors?: Array<{ message?: string; code?: number }>;
              };
              apiError = j?.errors?.[0]?.message || '';
            } catch {
              /* non-JSON body */
            }
          }
          apiDetail =
            ` | X CreateTweet API responded HTTP ${capture.status}` +
            (apiError ? ` with error: "${apiError}"` : ' (no error payload)');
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
          .catch(() => null);
        this._logger.warn(
          `X publish failed after confirmation poll — diagnostics: ${
            diag ? JSON.stringify(diag) : 'page unavailable'
          }${apiDetail}`,
        );
        try {
          await page.screenshot({ path: `/tmp/x-publish-failure-${Date.now()}.png` });
        } catch {
          /* screenshot is best-effort */
        }
      }
      throw new PublishError(
        'NETWORK',
        toastSeen
          ? 'X showed the success toast ("Your post was sent") but no tweet permalink was captured. ' +
            'The tweet may have been posted — please verify your X account.'
          : 'X did not confirm the tweet was published (no post permalink captured and no success toast appeared). ' +
            'The tweet may not have been posted — please verify your X account.',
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
}
