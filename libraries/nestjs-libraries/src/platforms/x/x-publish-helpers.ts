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
//   isSilentRejectionState     — the smoking-gun signature from the production
//                                logs: URL still on /compose/post, editor still
//                                holds the text, attachment still attached,
//                                no alert visible. Lets the adapter fail fast
//                                with a precise message instead of waiting 45s.

/** X's hard tweet length cap. */
export const MAX_TWEET_LENGTH = 280;

/** URL pattern for X's GraphQL tweet-creation endpoints (CreateTweet / CreateNote). */
export const CREATE_TWEET_RE = /\/(?:CreateTweet|CreateNote)(?:\?|$)/;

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
}

/**
 * Detect X's "silent rejection" state — the exact signature from the
 * production logs that caused the 45-second timeout.
 *
 * Silent rejection = the Post button click was swallowed by X (duplicate
 * content, soft rate-limit, account flag) and the compose dialog is STILL open
 * holding the unsent tweet, with no visible error toast.
 *
 * True iff ALL hold:
 *   - url is still on /compose/post (X never navigated away)
 *   - editor still holds text (editorChars > 0)
 *   - no alert element is visible (alerts empty)
 *
 * `attachmentCount` is informational and not part of the predicate: on a
 * successful post the attachment clears, but on a text-only tweet there is no
 * attachment to clear, so requiring attachmentCount===0 would misclassify
 * text-only posts.
 */
export function isSilentRejectionState(diag: ComposeDiagnostics): boolean {
  if (!diag || typeof diag !== 'object') return false;
  const onCompose =
    typeof diag.url === 'string' && diag.url.includes('/compose/post');
  const editorHoldsText =
    Number.isInteger(diag.editorChars) && diag.editorChars > 0;
  const noAlert = !Array.isArray(diag.alerts) || diag.alerts.length === 0;
  return onCompose && editorHoldsText && noAlert;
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
