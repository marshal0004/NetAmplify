// /home/z/my-project/NetAmplify/libraries/nestjs-libraries/src/platforms/x/x-publish-helpers.ts
// NetAmplify — Pure helpers for the X (Twitter) cookie adapter.
//
// These functions are EXTRACTED from x-cookie.adapter.ts so they can be unit
// tested without a real browser. They contain ZERO side effects and ZERO
// Playwright imports — pure string/JSON/regex logic only.
//
// Why each one exists (every fix maps to a real production incident):
//   buildTweetText             — central text assembly so tests can pin the
//                                exact body+url+hashtags layout the adapter
//                                sends to X. Was inline + untested.
//   appendDedupeSuffix         — X silently rejects near-duplicate tweets
//                                posted seconds apart (the intermittent
//                                "sometimes posts, sometimes not" failure).
//                                On retry (attempt ≥ 1) we append an invisible
//                                zero-width token so X sees a new tweet while
//                                the visible text is unchanged.
//   resolveMediaExtension      — was inline + duplicated between the local-file
//                                and HTTP-fetch branches. One source of truth.
//   classifyCreateTweetResponse — X returns HTTP 200 even when it rejects the
//                                tweet with an `errors` payload. The old code
//                                trusted 200 unconditionally → false success.
//                                This classifier demands a `rest_id` AND no
//                                top-level `errors`.
//   classifySubmitState         — the per-tick UI snapshot during the
//                                confirmation poll. Returns one of
//                                'submitted' (X accepted — dialog closed or
//                                toast shown or permalink reached),
//                                'rejected-duplicate' (the "already said
//                                that" toast), or 'pending' (still in flight,
//                                keep waiting). This REPLACES the old
//                                isSilentRejectionState 3-second heuristic,
//                                which fired false-positives before X's
//                                chunked-media finalization had time to send
//                                the CreateTweet request (3-8s in production).

/** X's hard tweet length cap. */
export const MAX_TWEET_LENGTH = 280;

/** URL pattern for X's GraphQL tweet-creation endpoints. X has renamed this
 *  endpoint over time: `CreateTweet` (original), `CreateNote` (notes), and
 *  `CreatePost` (current 2025+ naming). Match all three so a rename does not
 *  silently break submit verification. */
export const CREATE_TWEET_RE = /\/(?:CreateTweet|CreateNote|CreatePost)(?:\?|$)/;

/**
 * Invisible dedupe token appended on retry. A single U+200B (zero-width space)
 * is enough to make X's duplicate detector see a new tweet, while being
 * invisible to a human reader. The token is wrapped in newlines so it never
 * merges with the last visible word (X trims trailing whitespace, but a
 * trailing ZWSP on its own line survives).
 */
export const DEDUPE_SUFFIX = '\n\u200b';

/**
 * Visible length of the dedupe suffix. Used by appendDedupeSuffix to keep the
 * total tweet length under MAX_TWEET_LENGTH. (ZWSP is 1 code unit for JS
 * string length but invisible to X's counter — X counts it as 0 — but we are
 * conservative and treat the trailing newline as 1 visible char for clamping
 * so we never exceed 280 even if X changes its counting.)
 */
const DEDUPE_SUFFIX_RESERVE = 2;

/**
 * Build the final tweet text from the formatted post fields.
 *
 * Layout: `<body>\n<url>\n<#tag1> <#tag2>` with empty sections omitted.
 * Returns the assembled text AND its visible length so the caller can decide
 * whether to apply a dedupe suffix without re-measuring.
 */
export function buildTweetText(
  body: string,
  url?: string,
  hashtags?: string[],
): { text: string; length: number } {
  if (typeof body !== 'string') {
    throw new TypeError('buildTweetText: body must be a string');
  }
  const tagsLine =
    Array.isArray(hashtags) && hashtags.length > 0
      ? `\n${hashtags.map((t) => `#${t}`).join(' ')}`
      : '';
  const urlLine = url ? `\n${url}` : '';
  const text = `${body}${urlLine}${tagsLine}`.trim();
  return { text, length: text.length };
}

/**
 * Append a dedupe suffix to a tweet on retry attempts so X's anti-duplicate
 * filter doesn't silently reject the repost.
 *
 * Behaviour:
 *   - attempt === 0 (first try) → return the text unchanged.
 *   - attempt ≥ 1 → append DEDUPE_SUFFIX once. If the text already ends with
 *     the suffix (idempotent), do not append again.
 *   - If appending would push the text over MAX_TWEET_LENGTH, trim trailing
 *     visible characters from `text` until it fits, then append. We never
 *     truncate mid-word: we trim whole trailing tokens split on whitespace.
 *   - Never returns a string longer than MAX_TWEET_LENGTH.
 */
export function appendDedupeSuffix(
  text: string,
  attempt: number,
  maxLen: number = MAX_TWEET_LENGTH,
): string {
  if (typeof text !== 'string') {
    throw new TypeError('appendDedupeSuffix: text must be a string');
  }
  if (!Number.isInteger(attempt) || attempt < 0) {
    throw new TypeError('appendDedupeSuffix: attempt must be a non-negative integer');
  }
  if (!Number.isInteger(maxLen) || maxLen < DEDUPE_SUFFIX_RESERVE) {
    throw new TypeError('appendDedupeSuffix: maxLen must be >= DEDUPE_SUFFIX_RESERVE');
  }
  if (attempt === 0) {
    return text;
  }
  // Idempotent: never double-append.
  if (text.endsWith(DEDUPE_SUFFIX)) {
    return text;
  }
  // Reserve room for the suffix.
  const budget = maxLen - DEDUPE_SUFFIX_RESERVE;
  let trimmed = text;
  if (trimmed.length > budget) {
    // Trim whole trailing tokens (split on whitespace) until we fit.
    // If even a single token is too long, hard-cut at budget (rare — only
    // happens with a no-whitespace body longer than 278 chars).
    const tokens = trimmed.split(/(\s+)/);
    trimmed = '';
    for (const tok of tokens) {
      if ((trimmed + tok).length <= budget) {
        trimmed += tok;
      } else {
        break;
      }
    }
    trimmed = trimmed.trimEnd();
    if (trimmed.length > budget) {
      trimmed = trimmed.slice(0, budget);
    }
    if (trimmed.length === 0) {
      // Degenerate: no whole token fit (e.g. a single 280-char no-whitespace
      // body). Hard-cut the original to the budget so we can still append the
      // suffix — better to post a slightly truncated tweet on retry than to
      // resend the identical body X will reject again.
      trimmed = text.slice(0, budget);
    }
  }
  return `${trimmed}${DEDUPE_SUFFIX}`;
}

/**
 * Resolve the file extension for a downloaded media asset.
 *
 * @param url           The source URL/filename (used for extension sniffing
 *                      when contentType is absent).
 * @param contentType   HTTP Content-Type header (may be empty for local
 *                      files).
 * @param isVideo       True if the caller already classified the asset as a
 *                      video (overrides image sniffing).
 */
export function resolveMediaExtension(
  url: string,
  contentType: string | null | undefined,
  isVideo: boolean,
): string {
  if (typeof url !== 'string') {
    throw new TypeError('resolveMediaExtension: url must be a string');
  }
  if (isVideo) {
    return 'mp4';
  }
  const ct = (contentType || '').toLowerCase();
  if (ct.includes('png')) return 'png';
  if (ct.includes('gif')) return 'gif';
  if (ct.includes('webp')) return 'webp';
  const fromUrl = url.match(/\.(png|gif|webp)$/i)?.[1];
  if (fromUrl) return fromUrl.toLowerCase();
  return 'jpg';
}

/** Output of classifyCreateTweetResponse. */
export interface CreateTweetClassification {
  /** True only when X definitively accepted the tweet (200 + rest_id + no errors). */
  accepted: boolean;
  /** The numeric tweet id X assigned, when available. */
  restId?: string;
  /** The screen name (@handle) of the author, when available. */
  screenName?: string;
  /** A human-readable rejection reason, when the tweet was rejected. */
  error?: string;
}

/**
 * Strictly classify X's CreateTweet/CreateNote GraphQL response.
 *
 * The old adapter trusted HTTP 200 unconditionally — but X returns 200 with an
 * `errors` array when it rejects the tweet (duplicate, rate limit, account
 * flag, media failure). That false-positive caused the worker to mark the
 * target SUCCESS while no tweet was actually created.
 *
 * Acceptance requires ALL of:
 *   - HTTP 200
 *   - body parses as JSON
 *   - body contains a `"rest_id":"<digits>"` field (the new tweet's id)
 *   - body has no top-level `errors` array (and no `data.errors`)
 *
 * Any other combination is a rejection with the most specific reason we can
 * extract.
 */
export function classifyCreateTweetResponse(
  status: number,
  body: string | null,
): CreateTweetClassification {
  if (!Number.isInteger(status)) {
    throw new TypeError('classifyCreateTweetResponse: status must be an integer');
  }
  if (status !== 200) {
    let err: string | undefined;
    if (body) {
      err = extractErrorMessage(body);
    }
    return {
      accepted: false,
      error: err
        ? `X CreateTweet rejected (HTTP ${status}): ${err}`
        : `X CreateTweet rejected (HTTP ${status})`,
    };
  }
  if (!body) {
    return {
      accepted: false,
      error: 'X CreateTweet returned HTTP 200 with an empty body — tweet not created',
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    // 200 but non-JSON — treat as rejection (X occasionally returns HTML
    // error pages with a 200 status behind its WAF).
    return {
      accepted: false,
      error: 'X CreateTweet returned HTTP 200 with a non-JSON body — tweet not created',
    };
  }
  const errors = extractErrorsArray(parsed);
  if (errors && errors.length > 0) {
    const first = errors[0];
    const msg = (first && (first.message || first.code)) || 'unknown error';
    return {
      accepted: false,
      error: `X CreateTweet returned HTTP 200 but rejected the tweet: ${msg}`,
    };
  }
  const restId = body.match(/"rest_id":"(\d{10,})"/)?.[1];
  const screenName = body.match(/"screen_name":"([^"]+)"/)?.[1];
  if (!restId) {
    return {
      accepted: false,
      error: 'X CreateTweet returned HTTP 200 with no rest_id — tweet not created',
    };
  }
  return { accepted: true, restId, screenName };
}

/** Diagnostics shape captured from the compose page during the confirmation poll. */
export interface ComposeDiagnostics {
  url: string;
  editorChars: number;
  attachmentCount: number;
  alerts: string[];
  /** True if the success toast ("Your post was sent") is visible. */
  hasToast?: boolean;
  /** Tail of document.body.innerText — used to detect the duplicate toast
   *  when X renders it outside of a [role="alert"] container. */
  bodyTail?: string;
}

/** Outcome of {@link classifySubmitState}. */
export type SubmitState =
  /** X accepted the tweet — the compose dialog closed, OR the success toast
   *  fired, OR the page navigated to a /status/{id} permalink. */
  | 'submitted'
  /** X rejected with the explicit duplicate-content toast. */
  | 'rejected-duplicate'
  /** Still in flight — the compose dialog is open and we have no proof either
   *  way. The caller should keep polling (up to its hard timeout). */
  | 'pending';

/**
 * Classify the per-tick UI snapshot of X's compose dialog after the Post
 * button was clicked.
 *
 * This REPLACES the old `isSilentRejectionState` 3-second heuristic. That
 * heuristic was a false-positive machine: X's chunked-media submission flow
 * legitimately takes 3-8 seconds to finalize the upload server-side BEFORE it
 * sends the `CreateTweet` GraphQL request, so the "dialog still open + editor
 * holds text + no alert" signature is the NORMAL in-flight state, not a
 * rejection. The old code declared silent rejection in ~3s and threw, even
 * though X was about to succeed a few seconds later.
 *
 * The new model: only treat the dialog state as terminal when X gives an
 * EXPLICIT signal (the duplicate toast or a navigation away from compose with
 * a /status/ permalink). Otherwise return 'pending' and let the caller's hard
 * timeout (30s waiting for the CreateTweet request, 45s overall) be the only
 * failure trigger.
 */
export function classifySubmitState(diag: ComposeDiagnostics): SubmitState {
  if (!diag || typeof diag !== 'object') return 'pending';
  const url = typeof diag.url === 'string' ? diag.url : '';

  // 1. Explicit duplicate-content rejection toast.
  //    X shows "Whoops! You already said that." for near-duplicate tweets.
  //    We treat this as terminal-rejected (not pending) so the worker can
  //    surface a precise error instead of waiting the full timeout.
  const dupToast =
    (Array.isArray(diag.alerts) && diag.alerts.some((a) => /already said that/i.test(a || ''))) ||
    /already said that/i.test(diag.bodyTail || '');
  if (dupToast) return 'rejected-duplicate';

  // 2. Success toast ("Your post was sent.") — X's explicit confirmation.
  if (diag.hasToast) return 'submitted';

  // 3. Navigated to a /status/{id} permalink — X auto-opens the new tweet.
  if (/\/status\/\d+/.test(url) && !url.includes('/compose/post')) {
    return 'submitted';
  }

  // 4. Compose dialog closed without a permalink (X closed it after posting
  //    but stayed on /home). Treat as submitted — X only closes the dialog
  //    after the CreateTweet request succeeds.
  if (!url.includes('/compose/post') && !url.includes('/flow/login')) {
    return 'submitted';
  }

  // Otherwise: still in flight. Keep waiting.
  return 'pending';
}

// --- internal helpers (not exported) ---

interface GraphQLErrorLike {
  message?: string;
  code?: number | string;
}

function extractErrorsArray(parsed: unknown): GraphQLErrorLike[] | null {
  if (!parsed || typeof parsed !== 'object') return null;
  const rec = parsed as Record<string, unknown>;
  if (Array.isArray(rec.errors)) {
    return rec.errors as GraphQLErrorLike[];
  }
  // X nests errors under `data.errors` for some response shapes.
  const data = rec.data;
  if (data && typeof data === 'object') {
    const dataRec = data as Record<string, unknown>;
    if (Array.isArray(dataRec.errors)) {
      return dataRec.errors as GraphQLErrorLike[];
    }
    // CreateTweet.tweet_results.result.errors
    const tweetResults = dataRec.tweet_results;
    if (tweetResults && typeof tweetResults === 'object') {
      const trRec = tweetResults as Record<string, unknown>;
      const result = trRec.result;
      if (result && typeof result === 'object') {
        const rRec = result as Record<string, unknown>;
        if (Array.isArray(rRec.errors)) {
          return rRec.errors as GraphQLErrorLike[];
        }
      }
    }
  }
  return null;
}

function extractErrorMessage(body: string): string | undefined {
  try {
    const parsed = JSON.parse(body) as unknown;
    const errs = extractErrorsArray(parsed);
    if (errs && errs.length > 0) {
      const first = errs[0];
      if (first && (first.message || first.code !== undefined)) {
        return String(first.message || first.code);
      }
    }
  } catch {
    // Non-JSON body — surface a short snippet instead.
    const snippet = body.slice(0, 120).replace(/\s+/g, ' ').trim();
    return snippet ? `body: ${snippet}` : undefined;
  }
  return undefined;
}
