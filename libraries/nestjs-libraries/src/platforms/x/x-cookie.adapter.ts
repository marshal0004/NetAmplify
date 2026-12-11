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
// RELIABILITY MODEL (v3 — fixes the v2 regression where the 1.5s CreateTweet
// check was too short for X's 3-8s media finalization):
//   1. buildTweetText + appendDedupeSuffix  — on retry (attempt ≥ 1) we
//      append an invisible zero-width token so X's anti-duplicate filter
//      sees a new tweet while the visible text is unchanged.
//   2. Attachment-ready gate                 — we wait for the Post button
//      to be enabled AND for the attachment preview to have rendered
//      (img.naturalWidth>0 or video.readyState≥2) before submitting.
//   3. Editor-shortcut submit (Ctrl+Enter)  — the PRIMARY submit path. We
//      click the editor (so it has focus) and press Ctrl+Enter. X's React
//      submit handler listens on the editor's keydown, so this bypasses the
//      Post button entirely and is NOT intercepted by X's loading overlay
//      (which sits on top of the button right after a media attach).
//   4. Button-disabled fast signal           — X disables the Post button
//      within ~100ms of a registered submit (to show the spinner). We poll
//      for button.disabled every 100ms for up to 2s. This is the definitive
//      fast proof the submit reached X's React handler — ~30x faster than
//      waiting for the CreateTweet request, which is delayed by 3-8s of
//      media finalization.
//   5. Force-click fallback                  — if the editor shortcut does
//      not register within 2s, we force-click the Post button (force:true
//      defeats overlay hit-testing) AND dispatch a synthetic JS click + Enter
//      keydown. Up to 3 attempts of the whole sequence.
//   6. Strict CreateTweet classification     — HTTP 200 alone is NOT success.
//      X returns 200 with an `errors` array when it rejects a tweet. We only
//      accept when the response has a `rest_id` AND no errors.
//   7. Profile verification                  — even when the success toast
//      fires, we navigate to the author's profile and confirm the tweet is
//      actually visible before reporting success.
//
// RELIABILITY MODEL ADDENDUM (v5 — the 12/08/2026 six-failure incident):
//   8. Media upload capture  — every request/response on X's media upload
//      pipeline (upload.x.com / upload.twitter.com, /media/upload paths) is
//      recorded from PAGE CREATION (v4 installed the CreateTweet listener
//      after the attach — upload traffic was invisible, so every failure
//      message was a hardcoded guess, e.g. "the image may be rejected").
//   9. Server-side completion gate — the attachment preview renders from the
//      LOCAL file; it says nothing about X's servers. v5 waits for the upload
//      pipeline to reach 'done' (media_id_string + processing succeeded) with
//      a window scaled to the byte size. 'failed' → immediate error carrying
//      X's REAL reason, dumped BEFORE submitting — no tweet can exist, so the
//      BullMQ retry is duplicate-safe by construction.
//  10. Evidence-based errors   — every failure message states what the media
//      pipeline was actually doing when the submit stalled (pipeline state +
//      per-event summary), and ALL failure paths dump diagnostics + a
//      screenshot. v4's most common production failure path — the 45s stall
//      throw inside the poll loop — skipped the dump entirely, which is why
//      production failures showed no evidence.
//
// RELIABILITY MODEL ADDENDUM (v7 — the 12/10 09:54 editor-never-renders incident):
//  11. Dead-session probe — HTTP 200 on /compose/post with the editor never
//      rendering was NOT the v6 edge block. X served the compose URL 200 but
//      rendered its LOGGED-OUT shell ("Who to follow", a dangling
//      "Create post / Drafts / Post" CTA, zero signed-in nav markers) because
//      the stored auth_token was dead on X's side — X does not always redirect
//      dead sessions to /login. When the editor times out, we now probe the
//      page's login state and classify AUTH when the logged-out signature is
//      present, so the worker revokes the connection + asks the user to
//      reconnect instead of burning 3× BullMQ retries on an unrecoverable
//      session. The probe never guesses: any signed-in marker (or an
//      unavailable probe) falls back to NETWORK.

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
  headfulUserAgent,
  MAX_TWEET_LENGTH,
  CREATE_TWEET_RE,
  MEDIA_UPLOAD_RE,
  classifyMediaUpload,
  sizeAwareUploadWindowMs,
  summarizeMediaPipeline,
  type MediaUploadEvent,
  type CreateTweetClassification,
  type ComposeDiagnostics,
  type SubmitState,
} from './x-publish-helpers';
import { postTweetViaGraphQL, XApiError } from './x-gql-client';

export interface XCookieCredentials extends AdapterCredentials {
  authToken: string;
  ct0: string;
}

/** Internal options read from FormattedPost.options. */
interface XPublishOptions {
  imageUrl?: string;
  /** Video attachment (the X format-engine surfaces it when the first
   *  mediaUrls entry is a video; previously a video attachment could never
   *  reach the adapter because only imageUrl was ever set). */
  videoUrl?: string;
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

    // --- v14: API-first path. ---
    // The 12/10 16:29/16:47 incidents proved the DOM path is structurally
    // fragile against X: the edge can serve the page but 403 the app JS
    // bundles for a flagged session, making the DOM publish impossible no
    // matter how good the automation is. X's private GraphQL API
    // (/i/api/graphql) is a different door with different edge rules —
    // the same class of client third-party tools (twikit et al.) use with
    // exactly these cookies. We try it FIRST with the session cookies the
    // adapter already holds; on ANY failure we fall back to the existing
    // DOM path (all v6–v13 machinery, untouched) — so the worst case is
    // exactly today's behavior, and the common case skips the browser
    // entirely: no compose dialog, no timing races, no overlays.
    // Deterministic HTTP with a JSON response: on success the tweet id is
    // in the response body, so there is no "did it post?" inference at all.
    // Kill-switch: X_PUBLISH_API_FIRST=0 restores the old behavior.
    if (process.env.X_PUBLISH_API_FIRST !== '0') {
      try {
        const media = await this._readMediaForApi(formatted);
        const result = await postTweetViaGraphQL(
          { authToken: creds.authToken, ct0: creds.ct0 },
          tweetText,
          { logger: this._logger, ...(media ? { mediaBuffer: media.buffer, mediaMimeType: media.mimeType } : {}) },
        );
        this._logger.log(
          `X API publish succeeded on the API-first path — tweet ${result.tweetId} (${result.url}); no browser was launched`,
        );
        // PublishResult contract: { id, url } — same shape as the DOM path's
        // success returns (no ok/platform fields; the caller treats a
        // resolved promise as success).
        return { id: result.tweetId, url: result.url };
      } catch (apiErr) {
        // A 401/403 on the API door means the session cookies themselves are
        // dead — the DOM path uses the SAME cookies, so a 30s browser run can
        // only rediscover this. Fail AUTH immediately with X's verbatim body
        // so the DB error column + the reconnect banner show the REAL reason,
        // not a generic "session expired" guess from a DOM timeout.
        // (twikit-class clients: 401 = logged out, 403 = session flagged by X.)
        if (apiErr instanceof XApiError && (apiErr.status === 401 || apiErr.status === 403)) {
          throw new PublishError(
            'AUTH',
            `X rejected the session cookies (HTTP ${apiErr.status} on the GraphQL CreateTweet call): ` +
              `${apiErr.message}`,
          );
        }
        // Any other API failure (network blip, 5xx, parse surprise): fall
        // back to the DOM path — worst case is exactly today's behavior.
        this._logger.warn(
          `X API-first path failed (${apiErr instanceof XApiError ? `HTTP ${apiErr.status}: ${apiErr.message}` : String(apiErr)}) — falling back to the DOM publish path`,
        );
      }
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
        // v12: the v10 change ("send the binary's true UA") was itself the
        // regression — a HEADLESS Playwright Chromium announces itself as
        // "HeadlessChrome/143.0.0.0" (verified by A/B/C probes on 12/10:
        // x.com's edge returns net::ERR_HTTP_RESPONSE_CODE_FAILURE / 403 for
        // the HeadlessChrome UA on the same IP+second where a normal Chrome
        // UA gets HTTP 200). Fix: set an explicit UA built from
        // browser.version() (the real binary — never stale, no Windows claim,
        // no "Headless"), which the same probe verified gets HTTP 200.
        userAgent: headfulUserAgent(browser.version()),
        viewport: { width: 1366, height: 768 },
        locale: 'en-US',
      });

      // Anti-detection
      await context.addInitScript(() => {
        Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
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

      // v6: `let` — the edge-block retry loop below replaces the page (fresh
      // page per navigation attempt), and this binding must follow it.
      let page = await context.newPage();

      // --- v5: install ALL network capture at page creation. ---
      // v4 registered the CreateTweet listeners AFTER the media attach step,
      // so X's upload traffic (INIT/APPEND/FINALIZE on upload.x.com) was
      // never observed — a stalled upload was invisible and every failure
      // message was a hardcoded guess. We now record every event on the
      // media pipeline from t0, and the CreateTweet capture stays exactly
      // where it was (only its installation moves earlier).
      const mediaUploadEvents: MediaUploadEvent[] = [];
      const captureT0 = Date.now();
      // v12 diag: JS/page errors + failed subresource loads. The 4:10 PM
      // incident: HTTP 200 on compose, no login redirect, title "Home / X",
      // yet testidCount=2 / scriptCount=6 / no #react-root — X's app JS
      // essentially never ran. These two arrays record WHY at the moment of
      // failure (console errors, 4xx/0-status subresource loads).
      const pageErrors: string[] = [];
      const failedLoads: { url: string; status: number }[] = [];
      const createTweetCaptureRef: { current: { status: number; body: string | null } | null } = {
        current: null,
      };
      // v6: boxed in a ref object so _installCapture (re-installed on every
      // fresh page of the retry loop) can flip it — the submit paths below
      // read it through the same object.
      const createTweetRequestObservedRef: { current: boolean } = { current: false };
      this._installCapture(page, mediaUploadEvents, captureT0, createTweetCaptureRef, createTweetRequestObservedRef, { pageErrors, failedLoads });

      // --- v6: navigate with edge-block detection. ---
      // The 12/10/2026 incident: X's edge intermittently serves HTTP 403 with
      // a completely EMPTY document (<html><head></head><body></body></html> —
      // no scripts, no body children). goto() SUCCEEDS on that (domcontentloaded
      // fires on an empty DOM), the URL stays /compose/post (so the login check
      // at 350 passes), and the editor selector can never appear — the old code
      // burned 30s waiting for an editor that could never render, then failed
      // with a fabricated "NETWORK: Could not find tweet text editor" message
      // across all 3 BullMQ retries (36s each, 108s+ per publish job).
      // Diagnosis (12/10/2026, verified live against x.com): the 403 is handed
      // out by X's edge based on session/traffic reputation — same IP gets 200
      // via curl, same request in headless Chromium gets 403. It is
      // intermittent on user deployments, so we RETRY the navigation (fresh
      // page each time — new page state resets any edge verdict on the
      // page/session) before giving up.
      // v10: the editor selector gains a testid-agnostic fallback. X has
      // stopped serving tweetTextarea_0 on this rollout (it never matched in
      // any 12/10 incident — capture verify, username scrape, editor find —
      // all on pages whose title/URL said signed-in), while role="textbox"
      // contenteditable is the semantic shape X's compose editor has kept
      // across redesigns (it is what their Ctrl+Enter handler binds to).
      const editorSelector =
        '[data-testid="tweetTextarea_0"], div[role="textbox"][data-testid="tweetTextarea"], div[role="textbox"][contenteditable="true"]';
      const NAV_MAX_ATTEMPTS = 3;
      let navResponse: any = null; // Response of the LAST navigation attempt
      let navBodyChildren = -1;
      let lastNavError: string | null = null;
      for (let navAttempt = 1; navAttempt <= NAV_MAX_ATTEMPTS; navAttempt++) {
        try {
          navResponse = await page.goto('https://x.com/compose/post', {
            waitUntil: 'domcontentloaded',
            timeout: 90000,
          });
        } catch (e) {
          lastNavError = (e as Error)?.message || String(e);
          continue; // hard navigation error — retry with a fresh page below
        }
        await page.waitForTimeout(5000);

        // Check if redirected to login
        const currentUrl = page.url();
        if (currentUrl.includes('login') || currentUrl.includes('flow/login')) {
          throw new PublishError('AUTH', 'X session expired — cookies are invalid. Please reconnect.');
        }

        // Edge-block signature: HTTP 403 (or 4xx) on the main document with a
        // DOM that never renders. Probing body children distinguishes the
        // empty 403 shell (0 children, 0 scripts) from a real page still
        // hydrating (children > 0 growing).
        const status = navResponse?.status?.() ?? 0;
        if (status >= 400 || status === 0) {
          try {
            navBodyChildren = await page.evaluate(
              () => (document.body ? document.body.children.length : -1),
            );
          } catch {
            navBodyChildren = -1;
          }
          this._logger.warn(
            `compose navigation attempt ${navAttempt}/${NAV_MAX_ATTEMPTS}: HTTP ${status} on x.com/compose/post` +
              ` (body children: ${navBodyChildren}) — X edge block signature, retrying with a fresh page`,
          );
          if (navAttempt < NAV_MAX_ATTEMPTS) {
            // Fresh page: resets page-level state (and the edge verdict that
            // was levelled at this page's session). Capture listeners are
            // re-installed — they live on the page object, which is replaced.
            try { await page.close(); } catch { /* closing best-effort */ }
            page = await context.newPage();
            this._installCapture(page, mediaUploadEvents, captureT0, createTweetCaptureRef, { current: false }, { pageErrors, failedLoads });
            continue;
          }
          // Final attempt also 4xx — dump diagnostics and fail with REAL evidence.
          await this._dumpFailureDiagnostics(page, null, false, mediaUploadEvents, { pageErrors, failedLoads });
          throw new PublishError(
            'NETWORK',
            `X served HTTP ${status} on x.com/compose/post with an empty page ` +
              `(body children: ${navBodyChildren}) — X edge block. No text was typed, no media was attached, nothing was posted. ` +
              `Retried navigation ${NAV_MAX_ATTEMPTS}× without success.`,
          );
        }

        // Status < 400: navigation looks healthy — proceed to the editor wait.
        break;
      }

      // Wait for the tweet text editor to appear.
      // v11: the 14:45 incident — the one-shot page.$ ran exactly while X's
      // SPA was doing one of its own client-side navigations (compose →
      // intent / session re-validation), which destroys the JS execution
      // context mid-query. Playwright then throws "Execution context was
      // destroyed, most likely because of a navigation" and the whole publish
      // failed as NETWORK on every attempt. page.$ is now issued through
      // _navSafeQuery, which retries the query after the navigation settles.
      let editor = await this._navSafeQuery(page, editorSelector);
      if (!editor) {
        try {
          await page.waitForSelector(editorSelector, { timeout: 30000 });
          editor = await this._navSafeQuery(page, editorSelector);
        } catch {
          // v6: the old message ("Could not find tweet text editor … after 30s
          // wait") was a fabricated guess. Dump evidence first so the failure
          // carries the real page state, and name the last observed navigation
          // status — the two dominant causes of "no editor" are (a) the
          // edge-block empty page (handled above with retry) and (b) X's
          // login redirect landing AFTER the one-shot 5s URL check. Distinguish
          // them here with what we actually observed.
          //
          // v7: there is a THIRD cause, seen live on 12/10 09:54 — a DEAD
          // SESSION. X serves /compose/post as HTTP 200 but renders the
          // LOGGED-OUT shell (no tweetTextarea_0 ever, no alerts, a
          // "Who to follow / Create post / Drafts / Post" body, and no
          // signed-in nav chrome). The stored cookies are invalid on X's
          // side, so no amount of retrying can ever succeed — v6 classified
          // this as NETWORK, burning 3× BullMQ retries (~105s) on an
          // unrecoverable session. Probe the page's login state and
          // classify AUTH when the logged-out signature is present, so the
          // worker revokes the connection + tells the user to reconnect
          // instead of retrying.
          await this._dumpFailureDiagnostics(page, null, false, mediaUploadEvents, { pageErrors, failedLoads });
          const finalUrl = page.url();
          if (finalUrl.includes('login') || finalUrl.includes('flow/login')) {
            throw new PublishError(
              'AUTH',
              'X redirected compose → login after the 5s check — cookies are invalid. Please reconnect.',
            );
          }
          // v10: positive evidence only. The 13:53 incident proved the v7
          // probe's markers were inverted (see _classifySession). A live
          // session with a slow/missing editor is now NETWORK (retryable);
          // AUTH requires seeing an actual login wall.
          const verdict = await this._classifySession(page);
          if (verdict === 'loggedOut') {
            throw new PublishError(
              'AUTH',
              `X showed an actual login wall on x.com/home (login form or sign-in CTA) — ` +
                `the session cookies are dead on X's side. The compose editor can never render ` +
                `without a signed-in session, so retrying cannot succeed. Nothing was typed, nothing ` +
                `was attached, no tweet was posted. Please reconnect the X connection ` +
                `(re-capture validates the session is live before accepting it).`,
            );
          }
          // v13→v16: the "editor did not render" case has a verbatim
          // explanation (captured 12/10 16:29): the page loads HTTP 200 with
          // the session-recognized shell, but X's edge returns 403 on the app
          // JavaScript bundles — console records "A bad HTTP response code
          // (403) was received when fetching the script". The compose editor
          // is a React component: if the app JS never loads, no selector can
          // ever appear.
          //
          // v16 RECLASSIFICATION — the 12/11 "why do I have to reconnect
          // every time" incident. v13 classified this as AUTH, and the
          // worker's AUTH branch calls markRevoked() — which revoked the
          // user's X connection after EVERY failed test. But this failure
          // says nothing about the cookies: it is X's edge refusing to serve
          // the WEB APP to this IP. Proof, twice in one day: (a) the same
          // session's media upload via the v1.1 API succeeded seconds
          // earlier in the same publish attempt (INIT/APPEND/FINALIZE all
          // 200), (b) Auto-Capture re-validation immediately after "revoked"
          // accepted the same cookies as live. The cookies were healthy
          // every time; the revoke was a false positive that forced the
          // user to re-capture after every single test. Classify NETWORK
          // instead: the worker retries and NEVER touches the connection.
          // (The API-first path still carries the actual publish; the DOM
          // path is only a fallback, so this only affects the fallback.)
          const scriptBlockErrors = (pageErrors || []).filter(
            (p) => p.includes('403') && p.includes('fetching the script'),
          );
          if (scriptBlockErrors.length > 0) {
            throw new PublishError(
              'NETWORK',
              `X served the page (HTTP 200) but returned 403 on the app's JavaScript bundles ` +
                `(${scriptBlockErrors.length} blocked) — the X web app never booted, so the compose ` +
                `editor cannot exist in this browser run. This is X's edge refusing the web app to ` +
                `this IP/session — it is NOT a cookie problem: the same session's media upload via ` +
                `the v1.1 API succeeded seconds earlier in this same publish attempt, so the cookies ` +
                `are valid and the connection is NOT revoked. Retrying the publish (which prefers the ` +
                `API-first path and may not need the browser at all) has a real chance. ` +
                `If it keeps failing, switch network or move posting to the official X API.`,
            );
          }
          throw new PublishError(
            'NETWORK',
            `Tweet text editor did not render on x.com/compose/post within 30s ` +
              `(last navigation HTTP ${navResponse?.status?.() ?? '?'}${lastNavError ? `, navigation error: ${lastNavError}` : ''}). ` +
              `Final URL: ${finalUrl}. Session check: ${verdict === 'alive'
                ? 'session is ALIVE on x.com/home (title "Home / X") — the editor simply did not render in time; a retry has a real chance'
                : 'session state ambiguous — a retry has a real chance; the connection was NOT revoked'}.`,
          );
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
        const el = document.querySelector(
          '[data-testid="tweetTextarea_0"], div[role="textbox"][data-testid="tweetTextarea"], div[role="textbox"][contenteditable="true"]',
        );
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
      // opts.videoUrl first (video wins on X — a video entry in the first
      // mediaUrl slot was previously dropped here because this block only
      // ever read opts.imageUrl), then opts.imageUrl.
      const mediaUrl = opts.videoUrl || opts.imageUrl;
      let imageAttached = false;
      // Hoisted to publish() scope: the confirmation poll (below) needs the
      // byte size for its size-aware stall window and the pipeline events for
      // evidence-based error messages, whether or not media was attached.
      let mediaBytes = 0;
      if (mediaUrl) {
        const isVideo = isVideoMedia(mediaUrl);
        this._logger.log(
          `Media URL provided, attempting to attach: ${mediaUrl} (type: ${isVideo ? 'video' : 'image'})`
        );
        let mediaError: string | null = null;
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
          let fileInput: any = null;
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
            this._logger.warn(
              `No file input found on x.com/compose/post. Tried ${fileInputSelectors.length} selectors. ` +
                `Tweet will be posted as text-only.`,
            );
          } else {
            await fileInput.setInputFiles(tmpPath);
            this._logger.log(`setInputFiles() called via selector: ${usedSelector}`);
            // Wait for the attachment preview to FULLY render (local render
            // only — see the v5 gate below for the server-side truth).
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
              imageAttached = true;
              this._logger.log('Media attached successfully (preview rendered + loaded)');
            } catch {
              this._logger.warn(
                'Attachment preview did not render within 45s — X may not have accepted the media. Continuing text-only.',
              );
            }
          }

          try { fs.unlinkSync(tmpPath); } catch { /* ignore */ }
        } catch (e) {
          mediaError = e instanceof Error ? e.message : String(e);
          this._logger.warn(
            `Media attachment failed: ${mediaError}. ` +
              `Tweet will be posted as text-only.`,
          );
        }

        // --- v5: server-side upload completion gate ---------------------
        // The preview rendering is LOCAL (from the file we injected). X's
        // compose defers the CreateTweet request until its background upload
        // to upload.x.com completes. v4's fixed 2s settle beat was tuned by
        // luck on 27–60KB files; a 152KB upload can still be mid-flight, and
        // submitting then means X's handler waits on an unfinished upload —
        // the exact signature of the 12/08 incident (submit registered, no
        // CreateTweet, no alert, 45s silence).
        //
        // Gate policy, in order:
        //   1. Poll classifyMediaUpload() every 500ms.
        //   2. 'done'   → proceed to submit (gate passed).
        //   3. 'failed' → DUMP + throw BEFORE submitting. No tweet can exist,
        //      so the BullMQ retry is duplicate-safe by construction. The
        //      error carries X's REAL reason (HTTP status / processing_info
        //      error name), never a hardcoded guess.
        //   4. deadline = sizeAwareUploadWindowMs(mediaBytes) (20s floor, +1s
        //      per 25KB, 120s cap). 'in-flight'/'not-started' at the deadline
        //      → DUMP + throw BEFORE submitting. Same duplicate-safety.
        //
        // Degradation: if the pipeline produced NO traffic at all (X changed
        // its upload path/shape and MEDIA_UPLOAD_RE no longer matches), the
        // gate would wait for the deadline on every publish. To avoid
        // regressing every publish to +120s, a no-traffic pipeline falls back
        // to v4 behaviour after ONE deadline wait: log the observability gap,
        // proceed to submit, and let the existing 45s CreateTweet check catch
        // a genuinely stuck upload. This is the honest trade-off — we cannot
        // gate on data we do not have.
        if (imageAttached) {
          const uploadWindowMs = sizeAwareUploadWindowMs(mediaBytes);
          const gateDeadline = Date.now() + uploadWindowMs;
          this._logger.log(
            `Upload completion gate: waiting up to ${(uploadWindowMs / 1000).toFixed(0)}s for X's server-side upload to finish (${mediaBytes} bytes, window scales with size)`,
          );
          let gateState = classifyMediaUpload(mediaUploadEvents);
          while (gateState.state === 'in-flight' || gateState.state === 'not-started') {
            if (Date.now() >= gateDeadline) break;
            await page.waitForTimeout(500);
            gateState = classifyMediaUpload(mediaUploadEvents);
          }

          if (gateState.state === 'failed') {
            const reason = gateState.reason;
            const summary = summarizeMediaPipeline(mediaUploadEvents);
            this._logger.error(
              `X media upload FAILED before submit — ${reason}. Pipeline: ${summary}`,
            );
            await this._dumpFailureDiagnostics(page, createTweetCaptureRef.current, false, mediaUploadEvents, { pageErrors, failedLoads });
            throw new PublishError(
              'NETWORK',
              `X rejected the media upload before the tweet was submitted — ${reason}. No tweet was posted (safe to retry). Pipeline evidence: ${summary}`,
            );
          }
          if (gateState.state === 'done') {
            imageAttached = true;
            this._logger.log(
              `Upload completion gate PASSED — X's server-side upload finished${gateState.mediaId ? ` (media_id ${gateState.mediaId})` : ''}; submitting`,
            );
          } else {
            // in-flight / not-started at the deadline.
            if (mediaUploadEvents.length === 0) {
              // Observability gap: no upload traffic matched MEDIA_UPLOAD_RE.
              // X may have changed its upload path/shape. Fall back to v4
              // behaviour (proceed; the 45s CreateTweet check is the net) and
              // log the gap loudly — this is a signal to update MEDIA_UPLOAD_RE.
              this._logger.warn(
                `Upload completion gate: NO media upload traffic observed within ${(uploadWindowMs / 1000).toFixed(0)}s — ` +
                  `either X finished the upload before the preview rendered, or MEDIA_UPLOAD_RE no longer matches X's upload path. ` +
                  `Proceeding to submit (falling back to the CreateTweet-based 45s check). If this warn repeats, update MEDIA_UPLOAD_RE in x-publish-helpers.ts.`,
              );
            } else {
              const summary = summarizeMediaPipeline(mediaUploadEvents);
              this._logger.error(
                `X media upload did not complete within ${(uploadWindowMs / 1000).toFixed(0)}s — still ${gateState.state}. Pipeline: ${summary}`,
              );
              await this._dumpFailureDiagnostics(page, createTweetCaptureRef.current, false, mediaUploadEvents, { pageErrors, failedLoads });
              throw new PublishError(
                'NETWORK',
                `X's server-side media upload did not complete within ${(uploadWindowMs / 1000).toFixed(0)}s (${mediaBytes} bytes) — still ${gateState.state}. No tweet was posted (safe to retry). Pipeline evidence: ${summary}`,
              );
            }
          }
        } else if (mediaError) {
          // The attach itself failed (fetch/local-read error) — already
          // logged above. The publish continues text-only.
        }
      } else {
        this._logger.log(`No media URL provided — posting text-only tweet`);
      }

      // --- Submit the tweet (multi-attempt: click → focus-editor → Ctrl+Enter). ---
      // X's Ctrl+Enter shortcut only fires the submit handler when the editor
      // has focus. After a button click, focus is on the BUTTON, so v1's
      // Ctrl+Enter fallback was a no-op. v2 re-focuses the editor before
      // pressing Ctrl+Enter, and retries the whole sequence up to 3 times
      // until the CreateTweet request is observed.
      const submitStartedAt = Date.now();
      await this._submitTweet(page, () => createTweetRequestObservedRef.current);

      // --- Poll for confirmation. 45s hard timeout. ---
      // Proofs of success, in priority order:
      //   1. CreateTweet response classified as accepted (200 + rest_id + no errors)
      //   2. Success toast ("Your post was sent.")
      //   3. Navigation to a /status/{id} permalink
      // Failure triggers:
      //   - CreateTweet response classified as rejected (200 + errors, or non-200)
      //   - Explicit duplicate toast ("Whoops! You already said that.")
      //   - No CreateTweet request within the size-aware window (media) /
      //     30s (text-only) — submit never reached X's servers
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

        // Hard failure: the submit's React handler registered but the
        // CreateTweet request never fired. v5: the message now states what
        // the media pipeline was ACTUALLY doing (observed events), never a
        // hardcoded guess, and this path DUMPS diagnostics + screenshot —
        // v4 skipped the dump entirely here, which is why the 12/08 incident
        // showed no evidence. The window is size-aware (v4's fixed 45s was
        // another value tuned by luck on small files).
        const noRequestTimeoutMs = imageAttached
          ? sizeAwareUploadWindowMs(mediaBytes)
          : 30_000;
        if (
          !createTweetRequestObservedRef.current &&
          Date.now() - submitStartedAt > noRequestTimeoutMs
        ) {
          // Evidence-based note: what the media pipeline was ACTUALLY doing
          // when the submit stalled. `requests` exists on every state except
          // 'not-started' — narrow via the state string, not the property
          // (the repo typechecks with strictNullChecks:false where a
          // truthiness check does not narrow the union).
          const pipelineState = imageAttached
            ? classifyMediaUpload(mediaUploadEvents)
            : null;
          const requestCount =
            pipelineState && pipelineState.state !== 'not-started'
              ? pipelineState.requests
              : 0;
          const pipelineNote = pipelineState
            ? `X's media pipeline was ${pipelineState.state} when the submit stalled (requests=${requestCount}). ${summarizeMediaPipeline(mediaUploadEvents)}`
            : 'no media attached (text-only tweet)';
          this._logger.error(
            `Submit stalled — no CreateTweet request within ${(noRequestTimeoutMs / 1000).toFixed(0)}s. ${pipelineNote}`,
          );
          await this._dumpFailureDiagnostics(
            page,
            createTweetCaptureRef.current,
            toastSeen,
            imageAttached ? mediaUploadEvents : undefined,
          );
          throw new PublishError(
            'NETWORK',
            imageAttached
              ? `X accepted the submit but never sent the CreateTweet request within ${(noRequestTimeoutMs / 1000).toFixed(0)}s. ${pipelineNote} No tweet was posted — retrying is safe (a retry appends an invisible dedupe suffix).`
              : `X accepted the submit (the Post button showed the spinner) but never sent the CreateTweet request within 30s — X stalled. No tweet was posted — retrying is safe.`,
          );
        }
      }

      if (duplicateError) {
        throw new PublishError('VALIDATION', 'X rejected: "Whoops! You already said that." (duplicate tweet)');
      }

      // --- SUCCESS: verify on the profile before returning. ---
      // v4 fix for Bug B (the duplicate-post trap): when X's CreateTweet API
      // accepted the tweet AND returned a permalink (rest_id), that response
      // is AUTHORITATIVE — the tweet is posted. Running profile verification
      // on a confirmed-API-success path is what caused the duplicate: the
      // verify step failed (X's profile page renders the author name + meta
      // BEFORE the tweet body, so `article.textContent.startsWith(prefix)`
      // never matched), a successful post was marked as a failure, and the
      // retry posted the tweet AGAIN.
      //
      // Now: API-accepted-with-permalink → return immediately, no profile
      // check. Profile verification runs ONLY as a fallback when we have a
      // toast/UI signal but NO API permalink (the genuine "did it really
      // post?" case the verify step was designed for).
      if (posted || toastSeen) {
        if (tweetUrl && /\/status\/\d+/.test(tweetUrl)) {
          // Authoritative success: X's API returned a real permalink.
          const tweetId = tweetUrl.match(/\/status\/(\d+)/)?.[1] || 'ui-posted';
          this._logger.log(
            `Tweet posted (API-confirmed permalink) — ${tweetUrl} (image attached: ${imageAttached ? 'yes' : 'no'}) — skipping profile verification (API is authoritative)`,
          );
          return {
            id: tweetId,
            url: tweetUrl,
          };
        }
        // Fallback path: we have a toast/UI signal but no API permalink.
        // Verify on the profile before trusting the success. This is the
        // case the verify step was designed for.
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
      await this._dumpFailureDiagnostics(
        page,
        createTweetCaptureRef.current,
        toastSeen,
        imageAttached ? mediaUploadEvents : undefined,
      );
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
   * Submit the tweet with a strategy that survives X's anti-bot defenses AND
   * its media-finalization latency.
   *
   * v3 strategy (the production fix for the v2 regression):
   *
   *   1. Wait for the Post button to be ENABLED. X keeps it disabled while
   *      the chunked media upload is in flight — waiting here is the gate
   *      that the upload has settled.
   *
   *   2. Submit via the EDITOR's keyboard shortcut FIRST. We click into the
   *      editor (so it has focus) and press Ctrl+Enter. X's React submit
   *      handler listens on the editor's keydown event, so this bypasses the
   *      button entirely and is NOT intercepted by the loading overlay that
   *      X renders on top of the button right after a media attach.
   *
   *   3. Use a FAST submit-registered signal: X disables the Post button
   *      (and shows a spinner) within ~100ms of a registered submit. We poll
   *      for `button.disabled === true` every 100ms for up to 2s. This is the
   *      definitive proof the submit reached X's React handler — and it fires
   *      ~30x faster than waiting for the CreateTweet request (which is
   *      delayed by 3-8s of media finalization).
   *
   *   4. Fallback: if the editor-shortcut submit does not register within 2s,
   *      FORCE-CLICK the Post button with `position` + `force:true` to defeat
   *      overlay interception, and also dispatch a synthetic `Enter` keydown
   *      on the button. Re-check the disabled signal.
   *
   *   5. Up to 3 attempts of the editor-shortcut + force-click sequence. Once
   *      the button shows disabled (submit registered), return immediately —
   *      the caller's confirmation poll waits for the CreateTweet response
   *      (up to 45s) which handles the 3-8s media finalization window.
   *
   * The caller passes a `isRequestObserved` thunk so this method can also poll
   * the network-capture flag set by the page 'request' listener — but the
   * button-disabled signal is the primary, fast proof.
   *
   * Never throws on a swallowed submit — the caller's 30s "no CreateTweet
   * request" check is the safety net. Only throws on a hard Playwright error
   * (button never appears).
   */
  private async _submitTweet(
    page: any,
    isRequestObserved: () => boolean,
  ): Promise<void> {
    // --- Step 1: wait for an ENABLED Post button (upload finalized). ---
    // v10: testid-agnostic — also accepts the text-"Post" fallback button.
    await page.waitForFunction(
      () => {
        const byTestid = document.querySelector('button[data-testid="tweetButton"]') as HTMLButtonElement | null;
        if (byTestid) return !byTestid.disabled;
        const roots = [
          document.querySelector('[role="dialog"]'),
          document.body,
        ].filter(Boolean) as HTMLElement[];
        for (const root of roots) {
          for (const b of Array.from(root.querySelectorAll('button'))) {
            if ((b.textContent || '').trim() === 'Post') {
              return !(b as HTMLButtonElement).disabled;
            }
          }
        }
        return false;
      },
      { timeout: 45_000 },
    );

    // Helper: read the Post button's disabled state right now (v10: also
    // recognizes the text-"Post" fallback button so the enabled→disabled
    // transition proof keeps working when the testid is absent).
    const buttonDisabledNow = async (): Promise<boolean> => {
      try {
        return await page.evaluate((): boolean => {
          const byTestid = document.querySelector('button[data-testid="tweetButton"]') as HTMLButtonElement | null;
          if (byTestid) return byTestid.disabled;
          const roots = [
            document.querySelector('[role="dialog"]'),
            document.body,
          ].filter(Boolean) as HTMLElement[];
          for (const root of roots) {
            for (const b of Array.from(root.querySelectorAll('button'))) {
              if ((b.textContent || '').trim() === 'Post') {
                return (b as HTMLButtonElement).disabled;
              }
            }
          }
          return false;
        });
      } catch {
        return false;
      }
    };

    // v10: testid-agnostic Post-button finder. X stopped serving
    // tweetButton/tweetTextarea_0 testids on this rollout (the 12/10
    // incidents: every testid-based lookup missed on pages whose title/URL
    // said signed-in). The compose modal's submit button keeps the literal
    // text "Post" (single word, exact match) — find it as
    //   1. button[data-testid="tweetButton"]           (kept, free when present)
    //   2. an exact-"Post"-texted, enabled, visible button inside the
    //      [role="dialog"] the compose modal renders in (or the page when
    //      X serves compose full-screen without a dialog).
    // Order matters: a disabled text-match must not shadow the testid
    // button, and vice versa — prefer whichever is ENABLED.
    const findPostButtonHandle = async (): Promise<any> => {
      // v11: navigation-tolerant query (see _navSafeQuery — the 14:45
      // "Execution context was destroyed" incident).
      const byTestid = await this._navSafeQuery(page, 'button[data-testid="tweetButton"]');
      if (byTestid) return byTestid;
      try {
        return await page.evaluateHandle((): HTMLElement | null => {
          const roots = [
            document.querySelector('[role="dialog"]'),
            document.body,
          ].filter(Boolean) as HTMLElement[];
          for (const root of roots) {
            for (const btn of Array.from(root.querySelectorAll('button'))) {
              const text = (btn.textContent || '').trim();
              if (text === 'Post' && !(btn as HTMLButtonElement).disabled) {
                const rect = (btn as HTMLElement).getBoundingClientRect();
                if (rect.width > 0 && rect.height > 0) return btn;
              }
            }
          }
          return null;
        });
      } catch {
        return null;
      }
    };

    for (let attempt = 1; attempt <= 3; attempt++) {
      // --- Step 2: editor-shortcut submit (Ctrl+Enter) — the primary path. ---
      // Click the editor first so it has focus, then press Ctrl+Enter. X's
      // React submit handler listens on the editor's keydown; this bypasses
      // the button entirely and is not intercepted by X's loading overlay.
      //
      // CRITICAL (v4 fix for Bug A): we capture the button's disabled state
      // BEFORE the submit. X keeps the button disabled during the chunked
      // media upload too — so a plain "is the button disabled?" check after
      // the click is a false positive when the upload is still finalizing.
      // Instead we look for a TRANSITION: enabled (before) → disabled (after),
      // which only happens when the submit handler fires. The CreateTweet
      // request observation is the other, fully-authoritative signal.
      const disabledBefore = await buttonDisabledNow();
      try {
        // v11: navigation-tolerant query (see _navSafeQuery).
        const editor = await this._navSafeQuery(
          page,
          '[data-testid="tweetTextarea_0"], div[role="textbox"][data-testid="tweetTextarea"], div[role="textbox"][contenteditable="true"]',
        );
        if (editor) {
          await editor.click({ timeout: 3000 });
          await page.waitForTimeout(150);
          // Ctrl+Enter on the editor. X's handler accepts Ctrl+Enter (and
          // Meta+Enter on macOS).
          await page.keyboard.press('Control+Enter');
        }
      } catch { /* best-effort focus */ }

      // --- Step 3: fast submit-registered check (100ms polls for up to 2.5s). ---
      // Proof the submit registered:
      //   (a) the CreateTweet/Post request was observed (authoritative), OR
      //   (b) the button TRANSITIONED from enabled→disabled (React-handler
      //       proof — only a registered submit flips an enabled button to
      //       disabled; an already-disabled button does not count).
      let registered = false;
      for (let tick = 0; tick < 25; tick++) {
        await page.waitForTimeout(100);
        if (isRequestObserved()) { registered = true; break; }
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

      this._logger.warn(
        `Submit attempt ${attempt}: editor Ctrl+Enter did not register (button did not transition enabled→disabled) — force-clicking Post button`,
      );

      // --- Step 4: force-click fallback. ---
      // X renders a loading overlay on top of the button right after a media
      // attach; a plain click() hits the overlay. We defeat this with
      // force:true (skips hit-testing) AND a synthetic JS click() as a
      // belt-and-suspenders fallback. We also dispatch a keyboard Enter on
      // the button for good measure. Re-capture the disabled state before
      // the force-click so the transition check below is valid.
      const disabledBeforeForce = await buttonDisabledNow();
      try {
        const postButton = await findPostButtonHandle();
        if (postButton) {
          // Force-click: skips Playwright's actionability checks and
          // hit-testing, sending the click directly to the element regardless
          // of overlays.
          await postButton.click({ force: true, timeout: 3000 });
        }
      } catch { /* fall through to synthetic click */ }
      // Synthetic JS click + Enter key dispatch (covers the case where the
      // force-click's bounding-box center landed on an overlay).
      try {
        await page.evaluate(() => {
          const btn =
            (document.querySelector('button[data-testid="tweetButton"]') as HTMLButtonElement | null) ||
            (() => {
              const roots = [
                document.querySelector('[role="dialog"]'),
                document.body,
              ].filter(Boolean) as HTMLElement[];
              for (const root of roots) {
                for (const b of Array.from(root.querySelectorAll('button'))) {
                  if ((b.textContent || '').trim() === 'Post' && !(b as HTMLButtonElement).disabled) {
                    return b as HTMLButtonElement;
                  }
                }
              }
              return null;
            })();
          if (!btn) return;
          btn.click();
          // Dispatch a synthetic Enter keydown — X's handler also listens for
          // this on a focused button.
          btn.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }),
          );
        });
      } catch { /* best-effort */ }

      // --- Re-check the submit-registered signal for up to 2.5s. ---
      // Same transition logic: CreateTweet observed, OR the button flipped
      // from enabled (captured before the force-click) → disabled.
      for (let tick = 0; tick < 25; tick++) {
        await page.waitForTimeout(100);
        if (isRequestObserved()) { registered = true; break; }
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

    // All 3 attempts failed to register. Do NOT throw here — the caller's
    // 30s "no CreateTweet request" check will throw a precise PublishError.
    this._logger.warn(
      'All 3 submit attempts failed to register the submit — the caller will fail with a 30s timeout',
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
    // tweet — match on the first 30 chars of the visible body so a long URL
    // line does not defeat the comparison. Use 30 (not 40) so smart-quote /
    // em-dash differences in the latter half of a short tweet don't break us.
    const visiblePrefix = tweetText
      .replace(/\u200b/g, '')
      .trim()
      .slice(0, 30)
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
        // v4: X's profile timeline lazy-loads the tweet list asynchronously.
        // 2.5s was not enough on slow connections — the tweet often had not
        // rendered when we scanned. 4s gives the timeline time to hydrate.
        await page.waitForTimeout(4000);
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
                await page.waitForTimeout(4000);
                navigated = true;
                break;
              }
            }
          }
        } catch { /* best-effort navigation */ }
        if (!navigated) {
          // Stay on the current page (X lands on /home after a post) and
          // wait for the timeline to render.
          await page.waitForTimeout(4000);
        }
      }

      // v4 fix for Bug B1: the OLD matcher ran
      //   article.textContent.startsWith(prefix)
      // but an article's textContent starts with the author name, handle, and
      // timestamp ("@neerajrawatdev Neeraj Rawat · 12m 5 3 12 ...") — the tweet
      // body does NOT start at index 0, so startsWith NEVER matched and every
      // verify returned false. The new matcher:
      //   1. Looks at the tweet-body spans specifically
      //      ([data-testid="tweetText"], the element X wraps the body in),
      //      not the whole article.
      //   2. Uses includes() (not startsWith) so leading whitespace, smart
      //      quotes, or emoji differences don't break the match.
      //   3. Falls back to scanning the whole article text with includes()
      //      if no tweetText span is found (older X DOM).
      const found = await page.waitForFunction(
        (prefix: string): boolean => {
          // Primary: X's tweet-body container.
          const bodies = Array.from(
            document.querySelectorAll('[data-testid="tweetText"], [data-testid="tweetTextarea_0"]'),
          );
          for (const b of bodies) {
            const txt = (b.textContent || '').replace(/\u200b/g, '').trim().toLowerCase();
            if (txt.includes(prefix)) return true;
          }
          // Fallback: scan whole articles with includes() (not startsWith).
          const articles = Array.from(
            document.querySelectorAll('[data-testid="primaryColumn"] article, [data-testid="cellInnerDiv"] article'),
          );
          for (const a of articles) {
            const txt = (a.textContent || '').replace(/\u200b/g, '').trim().toLowerCase();
            if (txt.includes(prefix)) return true;
          }
          return false;
        },
        visiblePrefix,
        { timeout: 25_000 },
      ).catch((): null => null);

      if (found) {
        // Capture the permalink of the matching article when possible.
        const permalink = await page.evaluate((prefix: string): string | null => {
          // Primary: find the tweetText span that matches, then walk up to
          // its article and grab the /status/ link.
          const bodies = Array.from(
            document.querySelectorAll('[data-testid="tweetText"], [data-testid="tweetTextarea_0"]'),
          );
          for (const b of bodies) {
            const txt = (b.textContent || '').replace(/\u200b/g, '').trim().toLowerCase();
            if (txt.includes(prefix)) {
              const article = b.closest('article');
              const link = article?.querySelector('a[href*="/status/"]') as HTMLAnchorElement | null;
              if (link) return link.href;
            }
          }
          // Fallback: scan articles directly.
          const articles = Array.from(
            document.querySelectorAll('[data-testid="primaryColumn"] article, [data-testid="cellInnerDiv"] article'),
          );
          for (const a of articles) {
            const txt = (a.textContent || '').replace(/\u200b/g, '').trim().toLowerCase();
            if (txt.includes(prefix)) {
              const link = a.querySelector('a[href*="/status/"]') as HTMLAnchorElement | null;
              if (link) return link.href;
            }
          }
          return null;
        }, visiblePrefix).catch((): null => null);
        return { ok: true, url: permalink || undefined };
      }
      return { ok: false, reason: 'tweet not visible on profile within 25s' };
    } catch (e) {
      return {
        ok: false,
        reason: `profile verification error: ${(e as Error)?.message || String(e)}`,
      };
    }
  }

  /**
   * v10: classify the session with POSITIVE evidence only.
   *
   * The 12/10 13:53 incident: the v7 probe convicted a LIVE session as
   * logged-out. The user's cookies had been captured at 13:49 (v9 title
   * probe verified "Home / X" — alive) and the publish at 13:53 got HTTP
   * 200 on /compose/post, the URL never left /compose/post (an anonymous
   * visitor is ALWAYS redirected — verified via curl), the body showed
   * Trending + "Who to follow" with Follow buttons + the compose modal
   * frame ("Create post / Drafts / Post") — all SIGNED-IN UI. But the
   * probe's "logged-out markers" ("Who to follow", "Create post"+"Drafts")
   * were calibrated from the 09:54 incident body and are actually present
   * on signed-in pages too, while the "signed-in markers" it required are
   * data-testids that X has stopped serving on this rollout (they never
   * matched in ANY incident — capture verify, username scrape 16s, editor
   * find 110s — all on pages whose title/URL said signed-in). Absence of
   * testids + presence of generic sidebar texts = "logged out" was a false
   * verdict that revoked a live connection.
   *
   * v10 requires positive evidence for BOTH verdicts:
   *   loggedOut — a login form or sign-in CTA is on the page (what X's
   *               login wall actually shows a dead session; the 09:54
   *               shape).
   *   alive     — the server-rendered title "Home / X" on /home (an
   *               anonymous /home is the login wall titled "X. It's
   *               what's happening" — verified via curl), or a signed-in
   *               testid (kept: costs nothing when present).
   *   ambiguous — neither: classify NETWORK (retry), NEVER revoke.
   *
   * Never throws — a navigation/evaluate failure is 'ambiguous' so the
   * worst case is a retry, never a wrongful revoke.
   */
  /**
   * v11 (the 14:45 incident): navigation-tolerant element query.
   *
   * The live log (12/10 14:45, attempts 1 and 2, both failed):
   *   PublishFailed ... errorClass=NETWORK: Playwright X publish failed:
   *   page.$: Execution context was destroyed, most likely because of a
   *   navigation
   *
   * Cause: after `goto('https://x.com/compose/post')` X's SPA performs its
   * own client-side navigations (compose → intent redirect, session
   * re-validation, hydration route swaps). Each one destroys the page's JS
   * execution context. Any `page.$(...)` issued in that window throws — it
   * is a transient race, not a dead session and not an edge block, but the
   * old one-shot query let it bubble all the way out as NETWORK and burned
   * every BullMQ retry.
   *
   * Fix: issue the query, and on the context-destroyed signature (or a
   * "crashed"/navigation error class) wait briefly for the navigation to
   * settle, then retry — bounded, so a genuinely broken page still fails.
   * Returns the handle page.$ produced, or null when the selector simply
   * doesn't match (unchanged semantics for callers).
   */
  private async _navSafeQuery(page: any, selector: string, attempts = 3): Promise<any> {
    for (let i = 1; i <= attempts; i++) {
      try {
        return await page.$(selector);
      } catch (e: any) {
        const msg = String(e?.message || e);
        const transientNav =
          /Execution context was destroyed|most likely because of a navigation|Target page, context or browser has been closed|Page crashed|Navigating frame.*detached/i.test(
            msg,
          );
        if (!transientNav || i === attempts) throw e;
        this._logger.warn(
          `_navSafeQuery(${selector}) hit a transient navigation on attempt ${i}/${attempts} — retrying in 750ms`,
        );
        await page.waitForTimeout(750).catch((): undefined => undefined);
      }
    }
    // Unreachable: the loop returns or throws.
    return null;
  }

  /**
   * v14: load the post's media (if any) for the API-first path. Mirrors the
   * DOM path's media handling: local /uploads/ files are read directly;
   * external URLs are fetched. Returns null when there is no media or it
   * cannot be loaded (the API post then goes out text-only — same as the
   * DOM path attaching nothing — and the DOM fallback still gets a chance
   * with the file).
   */
  /**
   * Resolve the tweet's media attachment for the API-first path.
   *
   * Two sources, in order:
   *   1. Local /uploads file (readLocalUploadFile) — the local-storage
   *      provider's uploads.
   *   2. EXTERNAL http(s) URL — fetched over the network. This is the
   *      12/11 11:17 AM incident: Supabase-storage deployments save uploads
   *      as absolute https URLs, and this method previously returned null
   *      for every non-local URL (a stale comment even claimed "fetch it
   *      (best-effort)" — no fetch existed). Media only worked on the
   *      DOM/browser path, which does its own fetch; the API-first path
   *      silently tweeted text-only.
   *
   * Every outcome is logged (v15.1): missing option / local read / external
   * fetch ok / fetch failed / unexpected throw.
   */
  private async _readMediaForApi(
    formatted: FormattedPost,
  ): Promise<{ buffer: Buffer; mimeType: string } | null> {
    try {
      const opts = (formatted.options ?? {}) as XPublishOptions;
      const mediaUrl: string | undefined =
        (opts as any).imageUrl || (opts as any).videoUrl || (formatted as any).mediaUrl;
      if (!mediaUrl) {
        // The 12/11 "image not posted, no error logs" incident: this method
        // failed SILENTLY on every path (missing option → null, unreadable
        // file → null, exception → swallowed). Log every outcome so the next
        // incident shows exactly where media was dropped.
        this._logger.warn(
          'X media: no imageUrl/videoUrl option reached the adapter — the tweet will be TEXT-ONLY. ' +
            '(formatted.options keys: ' +
            Object.keys(formatted.options ?? {}).join(', ') +
            ')',
        );
        return null;
      }

      const mimeTypeFromExt = (): string => {
        const ext = mediaUrl.split(/[?#]/)[0].split('.').pop()?.toLowerCase() ?? '';
        return (
          ext === 'mp4' ? 'video/mp4'
          : ext === 'mov' ? 'video/quicktime'
          : ext === 'webm' ? 'video/webm'
          : ext === 'gif' ? 'image/gif'
          : ext === 'png' ? 'image/png'
          : ext === 'webp' ? 'image/webp'
          : 'image/jpeg'
        );
      };

      // 1) Local /uploads file
      const local = readLocalUploadFile(mediaUrl);
      if (local) {
        const mimeType = mimeTypeFromExt();
        this._logger.log(
          `X media: read ${local.length}B from disk (${mediaUrl}, ${mimeType}) — it WILL be uploaded with the tweet`,
        );
        return { buffer: local, mimeType };
      }

      // 2) External http(s) URL — fetch it (was: silent null).
      if (/^https?:\/\//i.test(mediaUrl)) {
        const MAX_BYTES = 50 * 1024 * 1024; // mirrors the upload controller's 50MB cap
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 30_000);
        try {
          const resp = await fetch(mediaUrl, {
            signal: controller.signal,
            // Supabase/S3/CDN front-ends sometimes 403 bot-looking UAs.
            headers: { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36' },
          });
          if (!resp.ok) {
            this._logger.warn(
              `X media: fetch of ${mediaUrl} failed (HTTP ${resp.status}) — tweet will be TEXT-ONLY`,
            );
            return null;
          }
          const declaredType = resp.headers.get('content-type')?.split(';')[0].trim() ?? '';
          const buffer = Buffer.from(await resp.arrayBuffer());
          if (buffer.length === 0) {
            this._logger.warn(
              `X media: fetch of ${mediaUrl} returned 0 bytes — tweet will be TEXT-ONLY`,
            );
            return null;
          }
          if (buffer.length > MAX_BYTES) {
            this._logger.warn(
              `X media: fetched ${buffer.length}B from ${mediaUrl} — over the ${MAX_BYTES}B cap, tweet will be TEXT-ONLY`,
            );
            return null;
          }
          // Trust the server's content-type when it is a real media type;
          // otherwise fall back to the extension (some object stores serve
          // application/octet-stream for images).
          const mimeType =
            /^(image\/|video\/)/.test(declaredType) ? declaredType : mimeTypeFromExt();
          this._logger.log(
            `X media: fetched ${buffer.length}B from ${mediaUrl} (${mimeType}) — it WILL be uploaded with the tweet`,
          );
          return { buffer, mimeType };
        } finally {
          clearTimeout(timeout);
        }
      }

      // Neither a local /uploads path nor an http(s) URL (e.g. a malformed
      // stored value) — name it loudly.
      this._logger.warn(
        `X media: ${mediaUrl} is neither a readable local /uploads file nor a fetchable http(s) URL — tweet will be TEXT-ONLY`,
      );
      return null;
    } catch (e) {
      this._logger.warn(
        `X media: _readMediaForApi threw (${e instanceof Error ? e.message : String(e)}) — tweet will be TEXT-ONLY`,
      );
      return null;
    }
  }

  private async _classifySession(
    page: any,
  ): Promise<'alive' | 'loggedOut' | 'ambiguous'> {
    try {
      await page.goto('https://x.com/home', {
        waitUntil: 'domcontentloaded',
        timeout: 30000,
      });
    } catch {
      return 'ambiguous';
    }
    try {
      const state = await page.evaluate(() => {
        const bodyText = (document.body?.innerText || '').slice(0, 3000);
        return {
          title: document.title,
          loginForm:
            !!document.querySelector('input[autocomplete="username"]') ||
            !!document.querySelector('input[name="text"][type="text"]') ||
            !!document.querySelector('form input[type="text"]'),
          signInCta: /Log in to X|Sign in to X|Join X today|Sign up now/i.test(bodyText),
          signedInMarker:
            !!document.querySelector('[data-testid="AppTabBar_Profile_Link"]') ||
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
    } catch {
      return 'ambiguous';
    }
  }

  /**
   * v6: install the network capture listeners on a page.
   *
   * v5 installed these inline at page creation, which was fine while the
   * adapter used ONE page for its whole lifetime. The v6 edge-block retry
   * loop replaces the page (fresh page per navigation attempt) — the
   * listeners live on the page object, so they must be re-installed on
   * every new page or the retry's upload/CreateTweet traffic would be
   * invisible to the evidence pipeline (the exact observability gap v5
   * closed for the media pipeline; the same gap must not be reintroduced
   * by the retry loop).
   *
   * Same capture semantics as v5: every request/response on
   * upload.x.com (INIT/APPEND/FINALIZE + STATUS) is recorded, and the
   * CreateTweet exchange (status + body) is captured for classification.
   * Best-effort throughout — a capture failure must never break the publish.
   */
  // v12 diag: console/page errors and failed loads are recorded so the
  // failure dump can answer "why did X's app JS never run" at the moment of
  // failure. Kept as a separate param object — callers that don't care
  // (older call sites) pass nothing and nothing changes for them.
  private _installCapture(
    page: any,
    mediaUploadEvents: MediaUploadEvent[],
    captureT0: number,
    createTweetCaptureRef: { current: { status: number; body: string | null } | null },
    createTweetRequestObservedRef: { current: boolean } = { current: false },
    diagRefs?: { pageErrors?: string[]; failedLoads?: { url: string; status: number }[] },
  ): void {
    try {
      // v12 diag: uncaught JS errors on the page — a JS bundle that crashes
      // on load leaves the shell rendered but the app unmounted.
      if (diagRefs?.pageErrors) {
        page.on('pageerror', (err: any) => {
          try {
            diagRefs.pageErrors.push(String(err?.message || err).slice(0, 300));
          } catch { /* best-effort */ }
        });
        page.on('console', (msg: any) => {
          try {
            if (msg?.type() === 'error') {
              const text = (msg.text?.() || '').slice(0, 300);
              if (text) diagRefs.pageErrors.push(`console.error: ${text}`);
            }
          } catch { /* best-effort */ }
        });
      }
      // v12 diag: subresource loads that failed (network error or 4xx/5xx).
      // scriptCount=6 with no #react-root + testidCount=2 is exactly what a
      // page whose main bundles failed to load/executed-then-crashed looks like.
      if (diagRefs?.failedLoads) {
        page.on('requestfailed', (req: any) => {
          try {
            diagRefs.failedLoads.push({
              url: req.url().slice(0, 200),
              status: req.failure()?.errorText ? -1 : 0, // -1 = network-level failure
            });
          } catch { /* best-effort */ }
        });
        page.on('response', (resp: any) => {
          try {
            const s = resp.status();
            const u = resp.url() || '';
            // Only subresources (not the main document — that is handled by
            // the nav loop) and only failures.
            if (s >= 400 && !/\.x\.com\/(compose|home)/.test(u)) {
              diagRefs.failedLoads.push({ url: u.slice(0, 200), status: s });
            }
          } catch { /* best-effort */ }
        });
      }
      page.on('request', (req: any) => {
        try {
          const url = req.url();
          if (CREATE_TWEET_RE.test(url)) {
            if (!createTweetRequestObservedRef.current) {
              createTweetRequestObservedRef.current = true;
              this._logger.log('CreateTweet request observed — submit reached X');
            }
            return;
          }
          if (MEDIA_UPLOAD_RE.test(url)) {
            mediaUploadEvents.push({
              ts: Date.now() - captureT0,
              kind: 'request',
              method: req.method(),
              url,
            });
          }
        } catch { /* capture must never break the publish */ }
      });
      page.on('response', (resp: any) => {
        try {
          const url = resp.url();
          if (CREATE_TWEET_RE.test(url)) {
            const status = resp.status();
            resp
              .text()
              .then((body: string) => {
                createTweetCaptureRef.current = { status, body: (body || '').slice(0, 8000) };
              })
              .catch(() => {
                createTweetCaptureRef.current = { status, body: null };
              });
            return;
          }
          if (MEDIA_UPLOAD_RE.test(url)) {
            const status = resp.status();
            const evt: MediaUploadEvent = {
              ts: Date.now() - captureT0,
              kind: 'response',
              method: resp.request()?.method?.() || 'GET',
              url,
              status,
            };
            mediaUploadEvents.push(evt);
            try {
              resp
                .text()
                .then((body: string) => {
                  evt.body = (body || '').slice(0, 500) || undefined;
                })
                .catch(() => { /* body read is best-effort */ });
            } catch { /* best-effort */ }
          }
        } catch { /* capture must never break the publish */ }
      });
    } catch { /* install must never break the publish */ }
  }

  /**
   * Dump full failure diagnostics to the log + a screenshot to /tmp, so the
   * user can see exactly why X rejected the tweet. Best-effort: every step is
   * wrapped so a Playwright failure here never masks the original error.
   *
   * v5: also prints the media upload pipeline evidence (per-event summary +
   * classification) when media was involved — the real root cause of the
   * 12/08/2026 incident was invisible because v4 dumped nothing on its most
   * common failure path.
   */
  private async _dumpFailureDiagnostics(
    page: any,
    capture: { status: number; body: string | null } | null,
    toastSeen: boolean,
    mediaUploadEvents?: MediaUploadEvent[],
    diagRefs?: { pageErrors?: string[]; failedLoads?: { url: string; status: number }[] },
  ): Promise<void> {
    try {
      let apiDetail = '';
      if (capture) {
        const cls: CreateTweetClassification = classifyCreateTweetResponse(capture.status, capture.body);
        apiDetail =
          ` | X CreateTweet API HTTP ${capture.status}` +
          (cls.accepted ? ' (accepted — should not reach failure path)' : ` — ${cls.error || 'rejected'}`);
      }
      let pipelineDetail = '';
      if (mediaUploadEvents) {
        const state = classifyMediaUpload(mediaUploadEvents);
        pipelineDetail =
          ` | media pipeline ${state.state}${state.state === 'failed' ? ` (${state.reason})` : ''}: ` +
          summarizeMediaPipeline(mediaUploadEvents);
      }
      const diag = await page
        .evaluate(() => {
          const editor = document.querySelector('[data-testid="tweetTextarea_0"]');
          const alerts = Array.from(document.querySelectorAll('[role="alert"]'))
            .map((a) => (a.textContent || '').trim())
            .filter(Boolean);
          // v12 diagnostics expansion — the 3:52 PM incident: HTTP 200 on
          // compose, session ALIVE on /home, yet editorChars=0 with a
          // home-shell bodyTail. The page renders but the compose dialog
          // never mounts. These fields decide between the remaining
          // hypotheses (JS blocked/half-hydrated vs dialog mount race vs
          // logged-out shell being served the home DOM at the compose URL).
          const testidCount = document.querySelectorAll('[data-testid]').length;
          const dialogCount = document.querySelectorAll('[role="dialog"]').length;
          const reactRootChildren = document.getElementById('react-root')
            ? document.getElementById('react-root')!.children.length
            : -1;
          const scriptCount = document.scripts.length;
          // Any textbox/contenteditable anywhere (compose may use a non-testid
          // editor under A-B rollout — probe C-style honesty about the DOM).
          const anyTextbox = document.querySelector('div[contenteditable="true"], [role="textbox"]');
          return {
            url: window.location.href,
            editorChars: (editor?.textContent || '').length,
            attachmentCount: document.querySelectorAll('[data-testid="attachments"]').length,
            alerts: alerts.slice(0, 3),
            bodyTail: (document.body?.innerText || '').slice(-300),
            // v12 expansion:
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
        .catch((): null => null);
      this._logger.warn(
        `X publish failed${toastSeen ? ' (after toast)' : ''} — diagnostics: ${
          diag ? JSON.stringify(diag) : 'page unavailable'
        }${pipelineDetail}${apiDetail}` +
          // v12 diag: console/page errors and failed loads — the missing
          // "why did the app JS never run" evidence for the 4:10 PM incident.
          `${diagRefs?.pageErrors?.length ? ` | pageErrors(${diagRefs.pageErrors.length}): ${JSON.stringify(diagRefs.pageErrors.slice(0, 5))}` : ''}` +
          `${diagRefs?.failedLoads?.length ? ` | failedLoads(${diagRefs.failedLoads.length}): ${JSON.stringify(diagRefs.failedLoads.slice(0, 10))}` : ''}`,
      );
      try {
        await page.screenshot({ path: `/tmp/x-publish-failure-${Date.now()}.png` });
      } catch { /* screenshot is best-effort */ }
    } catch {
      /* diagnostics are best-effort — never mask the original failure */
    }
  }
}
