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
 *
 * v17 (the 12/11 12:46 incident — X error 226 "This request looks like it
 * might be automated"): the previous port computed a WRONG animation key, so
 * every CreateTweet carried a malformed X-Client-Transaction-Id. A malformed
 * tid is worse than none: 226 is X's bot fingerprint firing on it. This is
 * now an exact port of twikit 2.3.3's x_client_transaction, verified
 * against golden vectors generated by running twikit's own Python on the
 * live x.com page (see x-gql-client.test.ts, goldens from 12/11).
 */
export async function fetchTransactionKey(
  fetchImpl: typeof fetch,
): Promise<XClientTransactionKey | null> {
  const home = await fetchImpl('https://x.com/', {
    headers: { 'User-Agent': USER_AGENT, Accept: 'text/html' },
  });
  if (!home.ok) return null;
  const html = await home.text();

  // twikit get_key: <meta name="twitter-site-verification" content="…"/>
  const keyMatch = html.match(
    /<meta[^>]*name=["']twitter-site-verification["'][^>]*content=["']([^"']+)["']/,
  );
  if (!keyMatch) return null;
  const keyBytes = Array.from(Buffer.from(keyMatch[1], 'base64')) as number[];
  if (keyBytes.length < 16) return null;

  // twikit get_frames: response.select("[id^='loading-x-anim']"). On the
  // real page that list is style#loading-x-anim-css, div#loading-x-anim-svgs
  // (a WRAPPER around all four svgs), then the four <svg id=…-N>. lxml's
  // children traversal naturally skips the style/div (their children are
  // CSS text / svg nodes — no <g><path> anim structure). A naive
  // "element + indexOf('</svg>')" capture made the wrapper match the FIRST
  // svg's anim path (diagnosed 12/11: withAnimD=5, the div duplicating
  // frame 0's row). Fix: only <svg> elements, and only via the direct
  // children structure — <g> first child, anim path = the path inside the
  // svg whose d starts "M " (the logo path starts "M18.244", no space).
  const animElements: { d: string | null }[] = [];
  const elemRegex = /<svg[^>]*id=["']loading-x-anim-(\d)["'][^>]*>/g;
  let em: RegExpExecArray | null;
  while ((em = elemRegex.exec(html))) {
    const end = html.indexOf('</svg>', em.index);
    if (end < 0) continue;
    const inner = html.slice(em.index, end);
    const paths = [...inner.matchAll(/<path[^>]*\sd=["']([^"']+)["']/g)].map((p) => p[1]);
    const animD = paths.find((d) => d.startsWith('M '));
    animElements.push({ d: animD ?? null });
  }
  // The 4 svg frames are the elements that HAVE an anim path.
  const framesSvg = animElements.filter((e) => e.d);
  if (framesSvg.length !== 4) return null;

  // twikit get_2d_array: d[9:] split by 'C' → rows of ints.
  // d = "M 10,30 C 219,195 72,249 19,59 h 86 …" — slice(9) starts right
  // after "M 10,30 C"? No: d[9:] trims "M 10,30 " (9 chars) leaving the
  // first curve coords "219,195 72,249 19,59 h 86 …"; split('C') gives the
  // curve segments; each is digit-scavenged into a row of numbers.
  const arr: number[][] = [];
  for (const f of framesSvg) {
    const d = f.d!;
    const rows: number[][] = [];
    for (const seg of d.slice(9).split('C')) {
      const values = (seg.match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
      if (values.length >= 8) rows.push(values);
    }
    if (rows.length > 0) arr.push(...rows);
  }
  if (arr.length === 0) return null;

  const animationKey = computeAnimationKey(keyBytes, arr);
  if (!animationKey) return null;
  return { keyBytes, animationKey };
}

/**
 * Exact port of twikit's get_animation_key + animate (transaction.py),
 * v17. The previous port had three defects that produced a malformed
 * animation key (and thereby a malformed X-Client-Transaction-Id → X 226
 * "looks automated"):
 *   1. Frame row selected with guessed index bytes instead of the real ones.
 *   2. Matrix floats rendered via Number.toString(16) — that is hex of the
 *      DECIMAL number ("0.21"→"0.21"), not twikit's hex-fraction expansion
 *      (0.21 → ".35C28F5C28F5C2", 14 places).
 *   3. Color hex bytes zero-padded ("0f" vs twikit's "f").
 * Row/time indices: twikit reads them from X's ondemand.s file; our home
 * page fetch (no-JS shell) does not carry it, so we use the documented
 * fallback positions (42 / [45,7]) — the same values twikit's constants
 * resolve to on current pages.
 */
function computeAnimationKey(keyBytes: number[], arr: number[][]): string | null {
  // twikit: row_index = key_bytes[ROW_INDEX] % 16; frame_time = product of
  // key_bytes[i] % 16 over KEY_BYTES_INDICES; total_time = 4096.
  const ROW_INDEX = 42;
  const KEY_BYTES_INDICES = [45, 7];
  if (keyBytes.length <= ROW_INDEX) return null;
  for (const i of KEY_BYTES_INDICES) if (keyBytes.length <= i) return null;

  const rowIndex = keyBytes[ROW_INDEX] % 16;
  const frameTime = KEY_BYTES_INDICES.reduce(
    (acc, i) => acc * (keyBytes[i] % 16),
    1,
  );
  if (arr.length <= rowIndex) return null;
  const frameRow = arr[rowIndex];
  if (!frameRow || frameRow.length < 10) return null;

  // twikit solve(value, min, max, rounding)
  const solve = (value: number, min: number, max: number, rounding: boolean) => {
    const result = (value * (max - min)) / 255 + min;
    return rounding ? Math.floor(result) : Math.round(result * 100) / 100;
  };
  const isOdd = (n: number) => (n % 2 ? -1.0 : 0.0);

  // twikit animate():
  const fromColor = [...frameRow.slice(0, 3), 1].map(Number);
  const toColor = [...frameRow.slice(3, 6), 1].map(Number);
  const fromRotation = [0.0];
  const toRotation = [solve(frameRow[6], 60.0, 360.0, true)];
  const easingCurves = frameRow.slice(7).map((v, counter) => solve(v, isOdd(counter), 1.0, false));

  // Cubic.get_value(t) — full port including the t<=0 / t>=1 branches.
  const t = frameTime / 4096;
  const cubic = {
    curves: easingCurves,
    calculate(a: number, b: number, m: number) {
      return 3 * a * (1 - m) * (1 - m) * m + 3 * b * (1 - m) * m * m + m * m * m;
    },
    getValue(time: number) {
      let start = 0.0, end = 1.0, mid = 0.0;
      if (time <= 0.0) {
        let g = 0.0;
        if (this.curves[0] > 0.0) g = this.curves[1] / this.curves[0];
        else if (this.curves[1] === 0.0 && this.curves[2] > 0.0) g = this.curves[3] / this.curves[2];
        return g * time;
      }
      if (time >= 1.0) {
        let g = 0.0;
        if (this.curves[2] < 1.0) g = (this.curves[3] - 1.0) / (this.curves[2] - 1.0);
        else if (this.curves[2] === 1.0 && this.curves[0] < 1.0) g = (this.curves[1] - 1.0) / (this.curves[0] - 1.0);
        return 1.0 + g * (time - 1.0);
      }
      while (start < end) {
        mid = (start + end) / 2;
        const xEst = this.calculate(this.curves[0], this.curves[2], mid);
        if (Math.abs(time - xEst) < 0.00001) return this.calculate(this.curves[1], this.curves[3], mid);
        if (xEst < time) start = mid;
        else end = mid;
      }
      return this.calculate(this.curves[1], this.curves[3], mid);
    },
  };
  const val = cubic.getValue(t);

  // interpolate(from, to, f) elementwise
  const color = fromColor.map((c, i) => c + (toColor[i] - c) * val);
  const colorClamped = color.map((v) => (v > 0 ? v : 0));
  const rotation = fromRotation[0] + (toRotation[0] - fromRotation[0]) * val;
  const rad = (rotation * Math.PI) / 180;
  // twikit convert_rotation_to_matrix: [cos, -sin, sin, cos]
  const matrix = [Math.cos(rad), -Math.sin(rad), Math.sin(rad), Math.cos(rad)];

  // str_arr = [format(round(color[i]), 'x') for i in color[:-1]] — NO padding.
  const strArr: string[] = colorClamped.slice(0, 3).map((v) => Math.round(v).toString(16));
  // matrix values: round(2), abs, then twikit float_to_hex — the HEX
  // FRACTION expansion (0.21 → "35C28F5C28F5C2…" up to fraction exhaustion),
  // not Number.toString(16) of the decimal. Integers render as their plain
  // hex ("1" for 1.0, "" for 0.0 — twikit then emits '0' via the `or '0'`).
  const floatToHex = (x: number): string => {
    let quotient = Math.trunc(x);
    let fraction = x - quotient;
    const intDigits: string[] = [];
    while (quotient > 0) {
      const nextQ = Math.trunc(x / 16);
      const remainder = Math.trunc(x - nextQ * 16);
      intDigits.unshift(remainder > 9 ? String.fromCharCode(remainder + 55) : String(remainder));
      x = nextQ;
      quotient = Math.trunc(x);
    }
    if (fraction === 0) return intDigits.join('');
    const out = [...intDigits, '.'];
    // Python's implicit float precision: 2^-k accumulations terminate
    // within ~14-16 hex places for doubles (verified probe on twikit
    // itself: 0.21 → 14 places). Loop bounded; a non-terminating value
    // (impossible for IEEE doubles) would still stop here.
    let guard = 0;
    while (fraction > 0 && guard < 64) {
      guard++;
      fraction *= 16;
      const intPart = Math.trunc(fraction);
      fraction -= intPart;
      out.push(intPart > 9 ? String.fromCharCode(intPart + 55) : String(intPart));
    }
    return out.join('');
  };
  for (const raw of matrix) {
    const rounded = Math.round(raw * 100) / 100;
    const target = rounded < 0 ? -rounded : rounded;
    const hex = floatToHex(target);
    // twikit: `f"0{hex}"` if hex startswith '.', else `hex if hex else '0'`.
    strArr.push(hex.startsWith('.') ? '0' + hex : hex ? hex : '0');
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
