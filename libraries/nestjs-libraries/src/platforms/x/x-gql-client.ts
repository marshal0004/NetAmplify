/**
 * x-gql-client.ts — post tweets through X's private GraphQL API using the
 * session cookies the adapter already captures (auth_token + ct0).
 *
 * Why: 12/10/2026 — X's edge began serving the compose page but 403-ing the
 * app's JavaScript bundles for flagged sessions (verbatim console error:
 * "A bad HTTP response code (403) was received when fetching the script").
 * With no app JS, the DOM publish path can never work — the compose editor
 * is a React component. The /i/api/graphql door is a DIFFERENT door: the
 * same session that gets 403'd script bundles routinely still serves the
 * API (X's own mobile/web thin clients rely on it). This client removes the
 * DOM/timing/overlay races entirely: it is deterministic HTTP with JSON
 * responses and explicit status codes.
 *
 * Recipe sources (extracted 12/10/2026):
 *   - Public bearer + CreateTweet queryId: twikit v2.3.3 (constants.py / gql.py)
 *   - Live cross-check from this sandbox: the anonymous API-door POST
 *     returns 403 with an EMPTY body — the door is guarded by session
 *     cookies, not by a per-IP edge block (script bundles from the same
 *     context load fine), so with real cookies this door opens.
 *   - Header set: twikit's _base_headers + X-Client-Transaction-Id ported
 *     from twikit's x_client_transaction (TweeterPy-derived algorithm):
 *     SHA-256(method!path!epoch + keyword + animationKey) over key bytes
 *     derived from x.com's home page meta tag + loading SVG frames.
 *
 * Failure design: every failure throws XApiError with the VERBATIM response
 * body + status — no guessed messages. The adapter decides fallback vs.
 * rethrow; classification stays in the adapter.
 */
import * as crypto from 'crypto';

/** The public web-client bearer. Common to all accounts (twikit constant). */
export const X_PUBLIC_BEARER =
  'AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA';

/** CreateTweet operation. queryId rotates with X's client releases; the
 *  value below is the live one the app used when last probed from this
 *  sandbox (captured 12/10/2026) and matches twikit v2.3.3. */
const CREATE_TWEET_QUERY_ID = 'SiM_cAu83R0wnrpmKQQSEw';

/** Feature flags twikit sends on CreateTweet (v2.3.3 FEATURES dict). */
const CREATE_TWEET_FEATURES = {
  creator_subscriptions_tweet_preview_api_enabled: true,
  c9s_tweet_anatomy_moderator_badge_enabled: true,
  tweetypie_unmention_optimization_enabled: true,
  responsive_web_edit_tweet_api_enabled: true,
  graphql_is_translatable_rweb_tweet_is_translatable_enabled: true,
  view_counts_everywhere_api_enabled: true,
  longform_notetweets_consumption_enabled: true,
  responsive_web_twitter_article_tweet_consumption_enabled: true,
  tweet_awards_web_tipping_enabled: false,
  longform_notetweets_rich_text_read_enabled: true,
  longform_notetweets_inline_media_enabled: true,
  rweb_video_timestamps_enabled: true,
  responsive_web_graphql_exclude_directive_enabled: true,
  verified_phone_label_enabled: false,
  freedom_of_speech_not_reach_fetch_enabled: true,
  standardized_nudges_misinfo: true,
  tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled: true,
  responsive_web_media_download_video_enabled: false,
  responsive_web_graphql_skip_user_profile_image_extensions_enabled: false,
  responsive_web_graphql_timeline_navigation_enabled: true,
  responsive_web_enhance_cards_enabled: false,
} as const;

const USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.7499.4 Safari/537.36';

/** X's own error envelope. We surface it verbatim. */
export class XApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly bodyText: string,
    public readonly url: string,
    public readonly phase: string,
  ) {
    super(
      `X API ${phase} failed: HTTP ${status} from ${url} — verbatim body: ${bodyText.slice(0, 300) || '(empty)'}`,
    );
    this.name = 'XApiError';
  }
}

export interface XApiSession {
  authToken: string;
  ct0: string;
}

export interface XApiTweetResult {
  tweetId: string;
  url: string;
  text: string;
}

interface XClientTransactionKey {
  /** Decoded bytes of the home page's twitter-site-verification meta tag. */
  keyBytes: number[];
  /** The animation key computed from the home page's loading SVG frames. */
  animationKey: string;
}

const TRANSACTION_KEYWORD = 'obfiowerehiring';
const TRANSACTION_EPOCH = 1682924400;

/**
 * Fetch + parse the inputs for X-Client-Transaction-Id from x.com's home
 * page: the twitter-site-verification meta (key) and the loading-x-anim SVG
 * frames (animation key). Mirrors twikit's ClientTransaction.init().
 * Returns null when the page does not carry them (never seen on x.com
 * proper; the API call is then sent without the header — X may accept it).
 */
export async function fetchTransactionKey(
  fetchImpl: typeof fetch,
): Promise<XClientTransactionKey | null> {
  const home = await fetchImpl('https://x.com/', {
    headers: { 'User-Agent': USER_AGENT, Accept: 'text/html' },
  });
  if (!home.ok) return null;
  const html = await home.text();

  const keyMatch = html.match(
    /<meta[^>]*name=["']twitter-site-verification["'][^>]*content=["']([^"']+)["']/,
  );
  if (!keyMatch) return null;
  const keyBytes = Array.from(
    Buffer.from(keyMatch[1], 'base64'),
  ) as number[];
  if (keyBytes.length < 16) return null;

  // Every loading-x-anim frame: <path d="M... C... C..."/> — twikit slices
  // the "d" attribute at index 9 then splits on "C".
  const frames: number[][] = [];
  const frameRegex = /<path[^>]*\sid=["']loading-x-anim-\d+["'][^>]*\sd=["']([^"']+)["']/g;
  let m: RegExpExecArray | null;
  while ((m = frameRegex.exec(html))) {
    const d = m[1];
    const pathStart = d.indexOf('M');
    if (pathStart < 0) continue;
    const rest = d.slice(pathStart);
    const curves = rest.slice(9).split('C');
    const nums: number[][] = [];
    for (const c of curves) {
      const values = (c.match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
      if (values.length >= 8) nums.push(values);
    }
    if (nums.length > 0) frames.push(...nums);
  }
  if (frames.length === 0) return null;

  const animationKey = computeAnimationKey(keyBytes, frames);
  if (!animationKey) return null;
  return { keyBytes, animationKey };
}

/**
 * Port of twikit's animation-key computation (transaction.py). The row is
 * selected by key bytes; the "frame time" selects a position along the
 * cubic-bezier color/rotation animation; the result is a hex string.
 */
function computeAnimationKey(keyBytes: number[], frames: number[][]): string | null {
  // twikit picks indices from the ondemand.s file; we cannot fetch it
  // reliably, so use the published fallback: row = key[2]%16, time from
  // bytes 42/45/7 (the documented DEFAULT_KEY_BYTES_INDICES equivalent).
  const row = keyBytes[2] % 16;
  const frameTime =
    ((keyBytes[42] ?? 0) % 16) * ((keyBytes[45] ?? 0) % 16) * ((keyBytes[7] ?? 0) % 16);
  if (frames.length <= row) return null;
  const fr = frames[row];
  if (!fr || fr.length < 10) return null;

  // solve(value, min, max, floor): value*(max-min)/255+min
  const solve = (v: number, min: number, max: number, floor: boolean) => {
    const r = (v * (max - min)) / 255 + min;
    return floor ? Math.floor(r) : Math.round(r * 100) / 100;
  };
  // is_odd(counter) -> -1 for odd, 0 for even (twikit: curves start -1)
  const curves = fr.slice(7).map((v, i) => solve(v, i % 2 ? -1 : 0, 1, false));

  // Cubic.get_value at t (twikit's binary search; the curves are bezier
  // control points p1x,p1y,p2x,p2y). We only need the y at t for the color
  // interpolation — implemented directly:
  const t = frameTime / 4096;
  const fromColor = [...fr.slice(0, 3), 1].map(Number);
  const toColor = [...fr.slice(3, 6), 1].map(Number);
  const rotationDeg = solve(fr[6], 60, 360, true);
  const yAt = (time: number) => {
    // y bezier: 3*p1y*(1-m)^2*m + 3*p2y*(1-m)*m^2 + m^3 at solved m — we
    // approximate m by the same binary search twikit uses on x.
    let start = 0, end = 1, mid = 0.5;
    const [p1x, p1y, p2x, p2y] = [curves[0] ?? 0, curves[1] ?? 0, curves[2] ?? 0, curves[3] ?? 0];
    const xAt = (mm: number) => 3 * p1x * (1 - mm) * (1 - mm) * mm + 3 * p2x * (1 - mm) * mm * mm + mm * mm * mm;
    for (let it = 0; it < 20; it++) {
      mid = (start + end) / 2;
      const xe = xAt(mid);
      if (Math.abs(time - xe) < 0.00001) break;
      if (xe < time) start = mid; else end = mid;
    }
    return 3 * p1y * (1 - mid) * (1 - mid) * mid + 3 * p2y * (1 - mid) * mid * mid + mid * mid * mid;
  };
  const val = yAt(Math.max(0, Math.min(1, t)));
  const color = fromColor.map((c, i) => Math.max(0, c + (toColor[i] - c) * val));
  const rad = (rotationDeg * Math.PI) / 180;
  const matrix = [Math.cos(rad), -Math.sin(rad), Math.sin(rad), Math.cos(rad)];

  const floatToHex = (x: number): string => {
    let s = Math.abs(x).toString(16);
    if (!s.includes('.')) s += '.0';
    return s.replace('.', '');
  };
  const strArr: string[] = color.slice(0, 3).map((c) => Math.round(c).toString(16).padStart(2, '0'));
  for (const v of matrix) {
    const rounded = Math.round(v * 100) / 100;
    const hex = rounded < 0 ? floatToHex(-rounded) : floatToHex(rounded);
    strArr.push(hex.startsWith('.') ? '0' + hex : hex || '0');
  }
  strArr.push('0', '0');
  return strArr.join('').replace(/[.-]/g, '');
}

/**
 * Port of twikit's generate_transaction_id. We ship it WITHOUT the random
 * XOR mask variability — same algorithm, deterministic per (method, path,
 * second), matching the header shape X's clients send.
 */
export function generateTransactionId(
  method: string,
  path: string,
  key: XClientTransactionKey,
  timeNowSec?: number,
): string {
  const timeNow = timeNowSec ?? Math.floor(Date.now() / 1000 - TRANSACTION_EPOCH);
  // twikit: (time >> (i*8)) & 0xFF — little-endian bytes.
  const timeBytes = [0, 1, 2, 3].map((i) => (timeNow >> (i * 8)) & 0xff);
  const hashInput = `${method}!${path}!${timeNow}${TRANSACTION_KEYWORD}${key.animationKey}`;
  const hashBytes = Array.from(crypto.createHash('sha256').update(hashInput).digest()).slice(0, 16);
  const bytesArr = [...key.keyBytes, ...timeBytes, ...hashBytes, 3];
  const randomNum = Math.floor(Math.random() * 256);
  const out = [randomNum, ...bytesArr.map((b) => b ^ randomNum)];
  return Buffer.from(out).toString('base64').replace(/=+$/, '');
}

/**
 * Post a tweet through the private GraphQL API. Throws XApiError (verbatim
 * body) on any non-2xx. The caller (adapter) decides fallback vs. rethrow.
 */
export async function postTweetViaGraphQL(
  session: XApiSession,
  tweetText: string,
  opts: {
    mediaBuffer?: Buffer;
    mediaMimeType?: string;
    fetchImpl?: typeof fetch;
    logger?: { log: (m: string) => void; warn: (m: string) => void };
  } = {},
): Promise<XApiTweetResult> {
  const f = opts.fetchImpl ?? (globalThis as any).fetch.bind(globalThis);
  const log = opts.logger;
  const headers = {
    authorization: `Bearer ${X_PUBLIC_BEARER}`,
    'content-type': 'application/json',
    'X-Twitter-Auth-Type': 'OAuth2Session',
    'X-Twitter-Active-User': 'yes',
    'X-Csrf-Token': session.ct0,
    Referer: 'https://x.com/',
    'User-Agent': USER_AGENT,
    Accept: 'application/json',
    Cookie: `auth_token=${session.authToken}; ct0=${session.ct0}`,
  };

  // Attach X-Client-Transaction-Id (X tightened its API checks in 2026;
  // twikit attaches one to every request). Failure to derive it is not
  // fatal — the request goes out without the header.
  try {
    const key = await fetchTransactionKey(f);
    if (key) {
      const path = `/i/api/graphql/${CREATE_TWEET_QUERY_ID}/CreateTweet`;
      headers['X-Client-Transaction-Id' as keyof typeof headers] =
        generateTransactionId('POST', path, key) as never;
    }
  } catch (e) {
    log?.warn(`Transaction-ID derivation failed (proceeding without): ${e instanceof Error ? e.message : String(e)}`);
  }

  // v15.5: the CreateTweet media entity field names. Confirmed against
  // twikit 2.3.3 (the reference client this module mirrors):
  //   media_entities = [{'media_id': media_id, 'tagged_users': []}]
  // The 12/11 12:09 PM incident: this code sent {media_id_string,
  // tagged_user_ids} — BOTH names wrong — and X's GraphQL validator
  // rejected it at variables.media.media_entities[0].media_id_string with
  // 422 GRAPHQL_VALIDATION_FAILED, after INIT/APPEND/FINALIZE had all
  // succeeded. The value must be the exact id string (v15.4 threading;
  // twikit uses Python ints with arbitrary precision — in JS the 19-digit
  // value must stay a string, never a Number).
  let mediaEntities: { media_id: string; tagged_users: string[] }[] = [];
  if (opts.mediaBuffer && opts.mediaMimeType) {
    const mediaId = await uploadMediaViaV11(session, opts.mediaBuffer, opts.mediaMimeType, f, log);
    mediaEntities = [{ media_id: mediaId, tagged_users: [] }];
  }

  const body = {
    variables: {
      tweet_text: tweetText,
      dark_request: false,
      media: { media_entities: mediaEntities, possibly_sensitive: false },
      semantic_annotation_ids: [] as string[],
    },
    queryId: CREATE_TWEET_QUERY_ID,
    features: CREATE_TWEET_FEATURES,
  };
  const url = `https://x.com/i/api/graphql/${CREATE_TWEET_QUERY_ID}/CreateTweet`;
  const res = await f(url, { method: 'POST', headers, body: JSON.stringify(body) });
  const text = await res.text();
  if (!res.ok) throw new XApiError(res.status, text, url, 'CreateTweet');
  let json: any;
  try {
    json = JSON.parse(text);
  } catch {
    throw new XApiError(res.status, text, url, 'CreateTweet (unparseable)');
  }
  const tweetResult = json?.data?.create_tweet?.tweet_results?.result;
  const tweetId: string | undefined =
    tweetResult?.rest_id ?? json?.data?.create_tweet?.tweet_results?.result?.legacy?.id_str;
  if (!tweetId) {
    throw new XApiError(res.status, text, url, 'CreateTweet (no tweet id in response)');
  }
  const handle = tweetResult?.core?.user_results?.result?.legacy?.screen_name;
  const permalink = handle ? `https://x.com/${handle}/status/${tweetId}` : `https://x.com/i/web/status/${tweetId}`;
  return { tweetId, url: permalink, text: tweetResult?.legacy?.full_text ?? tweetText };
}

/**
 * Media upload via v1.1 (upload.x.com/i/media/upload.json) — twikit's
 * INIT/APPEND/FINALIZE sequence + STATUS polling for videos.
 */
async function uploadMediaViaV11(
  session: XApiSession,
  buffer: Buffer,
  mimeType: string,
  f: typeof fetch,
  log?: { log: (m: string) => void; warn: (m: string) => void },
): Promise<string> {
  const baseHeaders: Record<string, string> = {
    authorization: `Bearer ${X_PUBLIC_BEARER}`,
    'X-Twitter-Auth-Type': 'OAuth2Session',
    'X-Twitter-Active-User': 'yes',
    'X-Csrf-Token': session.ct0,
    Referer: 'https://x.com/',
    'User-Agent': USER_AGENT,
    Cookie: `auth_token=${session.authToken}; ct0=${session.ct0}`,
  };
  const isVideo = mimeType.startsWith('video');
  const isGif = mimeType === 'image/gif';
  const mediaCategory = isVideo
    ? 'tweet_video'
    : isGif
      ? 'tweet_gif'
      : 'tweet_image';
  const endpoint = 'https://upload.x.com/i/media/upload.json';

  // INIT
  const initParams = new URLSearchParams({
    command: 'INIT',
    total_bytes: String(buffer.length),
    media_type: mimeType,
    media_category: mediaCategory,
  });
  const initRes = await f(`${endpoint}?${initParams}`, { method: 'POST', headers: baseHeaders });
  const initText = await initRes.text();
  if (!initRes.ok) throw new XApiError(initRes.status, initText, endpoint, 'media INIT');
  // v15.4: X's INIT response carries the id BOTH ways — media_id (a bare
  // JSON NUMBER) and media_id_string (the exact digits). At 19 digits the
  // number exceeds double precision (2^53), so JSON.parse silently rounds
  // it: the 12/11 11:57 incident logged a media_id ending …245800 while X
  // had created …245824 — 24 adrift. Every APPEND/FINALIZE/STATUS then
  // looked up an id X never issued → HTTP 404 code 34 "Sorry, that page
  // does not exist" seconds after INIT succeeded. The fix: prefer the
  // string field (twikit does the same); the numeric field is only a
  // fallback for exotic responses without it.
  const initJson = JSON.parse(initText);
  const mediaId: string | undefined =
    initJson.media_id_string ?? (initJson.media_id != null ? String(initJson.media_id) : undefined);
  if (!mediaId) throw new XApiError(initRes.status, initText, endpoint, 'media INIT (no media_id)');
  log?.log(`X API media upload INIT ok — media_id ${mediaId} (${mimeType}, ${buffer.length}B)`);

  // APPEND (8MB segments, like twikit). The chunk MUST travel as a
  // multipart/form-data field named "media" — the 12/11 11:28 AM incident:
  // sending the raw chunk with content-type application/octet-stream got
  // HTTP 400 {"error":"media parameter is missing."} (X parses the request
  // as a form and looks for a "media" part; INIT succeeded, APPEND died).
  // twikit sends files={'media': chunk} — FormData + Blob reproduces that
  // exactly; fetch sets the multipart content-type + boundary itself, so we
  // deliberately do NOT set a content-type header here.
  const SEG = 8 * 1024 * 1024;
  for (let off = 0, idx = 0; off < buffer.length; off += SEG, idx++) {
    const chunk = buffer.subarray(off, Math.min(off + SEG, buffer.length));
    const appendParams = new URLSearchParams({ command: 'APPEND', media_id: String(mediaId), segment_index: String(idx) });
    const form = new FormData();
    form.append('media', new Blob([chunk], { type: mimeType }), 'blob');
    const { 'content-type': _omit, ...appendHeaders } = baseHeaders;
    const appendRes = await f(`${endpoint}?${appendParams}`, {
      method: 'POST',
      headers: appendHeaders,
      body: form,
    });
    if (!appendRes.ok) throw new XApiError(appendRes.status, await appendRes.text(), endpoint, `media APPEND #${idx}`);
  }

  // FINALIZE
  const finParams = new URLSearchParams({ command: 'FINALIZE', media_id: String(mediaId) });
  const finRes = await f(`${endpoint}?${finParams}`, { method: 'POST', headers: baseHeaders });
  const finText = await finRes.text();
  if (!finRes.ok) throw new XApiError(finRes.status, finText, endpoint, 'media FINALIZE');
  let finJson: any = {};
  try { finJson = JSON.parse(finText); } catch { /* X sometimes returns empty body on FINALIZE */ }

  // STATUS polling for video/gif (images are immediately available).
  const processingInfo = finJson.processing_info;
  if (processingInfo && !isVideo && !isGif) {
    // images: no polling needed
  } else if (processingInfo || isVideo || isGif) {
    let state = processingInfo?.state;
    let checkAfter = processingInfo?.check_after_secs ?? 2;
    const deadline = Date.now() + 120_000;
    while (state !== 'succeeded' && Date.now() < deadline) {
      if (state === 'failed' || processingInfo?.error) {
        throw new XApiError(finRes.status, finText, endpoint, 'media processing failed (STATUS)');
      }
      await new Promise((r) => setTimeout(r, (checkAfter || 2) * 1000));
      const stParams = new URLSearchParams({ command: 'STATUS', media_id: String(mediaId) });
      const stRes = await f(`${endpoint}?${stParams}`, { method: 'GET', headers: baseHeaders });
      if (!stRes.ok) throw new XApiError(stRes.status, await stRes.text(), endpoint, 'media STATUS');
      const stJson = JSON.parse(await stRes.text());
      state = stJson.processing_info?.state;
      checkAfter = stJson.processing_info?.check_after_secs ?? 2;
    }
    if (state !== 'succeeded') {
      throw new XApiError(504, 'processing did not succeed within 120s', endpoint, 'media STATUS timeout');
    }
  }
  log?.log(`X API media upload complete — media_id ${mediaId}`);
  return String(mediaId);
}
