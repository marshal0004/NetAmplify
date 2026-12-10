// /home/z/my-project/NetAmplify/libraries/nestjs-libraries/src/platforms/x/x-publish-helpers.test.ts
// Vitest unit tests for the pure X publish helpers.
//
// Per docs/09-TESTING-STRATEGY.md Rule #1: "Mock at the HTTP boundary only."
// These helpers are pure functions — no mocking needed, just inputs/outputs.

import { describe, it, expect } from 'vitest';
import {
  buildTweetText,
  appendDedupeSuffix,
  resolveMediaExtension,
  classifyCreateTweetResponse,
  classifySubmitState,
  MAX_TWEET_LENGTH,
  DEDUPE_SUFFIX,
  CREATE_TWEET_RE,
  MEDIA_UPLOAD_RE,
  classifyMediaUpload,
  sizeAwareUploadWindowMs,
  summarizeMediaPipeline,
  UPLOAD_WINDOW_MIN_MS,
  UPLOAD_WINDOW_MAX_MS,
  headfulUserAgent,
  type MediaUploadEvent,
} from './x-publish-helpers';

describe('buildTweetText', () => {
  it('assembles body + url + hashtags in the documented order (happy path)', () => {
    const { text, length } = buildTweetText('Hello world', 'https://example.com', ['ai', 'x']);
    expect(text).toBe('Hello world\nhttps://example.com\n#ai #x');
    expect(length).toBe(text.length);
  });

  it('omits url and hashtags when not provided (edge: minimal body)', () => {
    const { text } = buildTweetText('Just text');
    expect(text).toBe('Just text');
  });

  it('trims leading/trailing whitespace from the final text (edge: padded input)', () => {
    const { text } = buildTweetText('  padded  ', undefined, []);
    expect(text).toBe('padded');
  });

  it('throws TypeError when body is not a string (error path)', () => {
    expect(() => buildTweetText(undefined as unknown as string)).toThrow(TypeError);
  });

  it('handles empty hashtags array by omitting the tags line', () => {
    const { text } = buildTweetText('body', 'https://u.io', []);
    expect(text).toBe('body\nhttps://u.io');
  });
});

describe('appendDedupeSuffix', () => {
  it('returns text unchanged on attempt 0 (happy: first try, no suffix)', () => {
    expect(appendDedupeSuffix('hello', 0)).toBe('hello');
  });

  it('appends the dedupe suffix on attempt 1 (happy: retry)', () => {
    expect(appendDedupeSuffix('hello', 1)).toBe(`hello${DEDUPE_SUFFIX}`);
  });

  it('is idempotent — does not double-append on attempt 2 if already suffixed (edge)', () => {
    const once = appendDedupeSuffix('hello', 1);
    const twice = appendDedupeSuffix(once, 2);
    expect(twice).toBe(once);
  });

  it('clamps a too-long body so total length never exceeds MAX_TWEET_LENGTH (edge)', () => {
    const long = 'a'.repeat(MAX_TWEET_LENGTH); // already at the cap
    const out = appendDedupeSuffix(long, 1);
    expect(out.length).toBeLessThanOrEqual(MAX_TWEET_LENGTH);
    expect(out.endsWith(DEDUPE_SUFFIX)).toBe(true);
  });

  it('trims whole trailing tokens rather than mid-word when clamping (edge)', () => {
    // 5 chars per word + 1 space; build a body that needs trimming by one word.
    const body = 'word '.repeat(60) + 'tail'; // ~305 chars
    const out = appendDedupeSuffix(body, 1);
    expect(out.length).toBeLessThanOrEqual(MAX_TWEET_LENGTH);
    expect(out.endsWith(DEDUPE_SUFFIX)).toBe(true);
    // The visible portion should still end on a word boundary (no partial 'wo').
    const visible = out.slice(0, out.length - DEDUPE_SUFFIX.length);
    expect(visible.endsWith(' ')).toBe(false);
  });

  it('throws TypeError on non-string text (error path)', () => {
    expect(() => appendDedupeSuffix(123 as unknown as string, 1)).toThrow(TypeError);
  });

  it('throws TypeError on negative attempt (error path)', () => {
    expect(() => appendDedupeSuffix('hello', -1)).toThrow(TypeError);
  });

  it('throws TypeError when maxLen is too small to hold the suffix (error path)', () => {
    expect(() => appendDedupeSuffix('hello', 1, 1)).toThrow(TypeError);
  });
});

describe('resolveMediaExtension', () => {
  it('returns mp4 when isVideo is true regardless of content-type (happy)', () => {
    expect(resolveMediaExtension('https://x.com/foo.png', 'image/png', true)).toBe('mp4');
  });

  it('sniffs png from content-type for an image URL without extension (edge)', () => {
    expect(resolveMediaExtension('https://cdn.test/blob', 'image/png', false)).toBe('png');
  });

  it('sniffs gif from the URL when content-type is absent (edge)', () => {
    expect(resolveMediaExtension('https://cdn.test/anim.GIF', '', false)).toBe('gif');
  });

  it('defaults to jpg when nothing else matches (edge: unknown content)', () => {
    expect(resolveMediaExtension('https://cdn.test/blob', 'application/octet-stream', false)).toBe('jpg');
  });

  it('throws TypeError when url is not a string (error path)', () => {
    expect(() => resolveMediaExtension(null as unknown as string, '', false)).toThrow(TypeError);
  });
});

describe('classifyCreateTweetResponse', () => {
  it('accepts a 200 with rest_id and no errors (happy path)', () => {
    const body = JSON.stringify({
      data: { create_tweet: { tweet_results: { result: { rest_id: '1234567890', core: { user_results: { result: { legacy: { screen_name: 'me' } } } } } } } },
    });
    const r = classifyCreateTweetResponse(200, body);
    expect(r.accepted).toBe(true);
    expect(r.restId).toBe('1234567890');
    expect(r.screenName).toBe('me');
    expect(r.error).toBeUndefined();
  });

  it('rejects a 200 carrying a top-level errors array (edge: the false-positive bug)', () => {
    const body = JSON.stringify({ errors: [{ message: 'You are not allowed to create a Tweet', code: 226 }] });
    const r = classifyCreateTweetResponse(200, body);
    expect(r.accepted).toBe(false);
    expect(r.error).toContain('You are not allowed to create a Tweet');
  });

  it('rejects a 200 with nested data.errors (edge: nested error shape)', () => {
    const body = JSON.stringify({ data: { errors: [{ message: 'duplicate content' }] } });
    const r = classifyCreateTweetResponse(200, body);
    expect(r.accepted).toBe(false);
    expect(r.error).toContain('duplicate content');
  });

  it('rejects a 200 with an empty body (edge)', () => {
    const r = classifyCreateTweetResponse(200, '');
    expect(r.accepted).toBe(false);
    expect(r.error).toContain('empty body');
  });

  it('rejects a 200 with non-JSON body (edge: WAF HTML page with 200 status)', () => {
    const r = classifyCreateTweetResponse(200, '<html>oops</html>');
    expect(r.accepted).toBe(false);
    expect(r.error).toContain('non-JSON');
  });

  it('rejects a 200 with JSON but no rest_id (edge: 200 with empty result)', () => {
    const r = classifyCreateTweetResponse(200, JSON.stringify({ data: {} }));
    expect(r.accepted).toBe(false);
    expect(r.error).toContain('no rest_id');
  });

  it('rejects a non-200 status with the parsed error message (error path)', () => {
    const body = JSON.stringify({ errors: [{ message: 'Rate limit exceeded' }] });
    const r = classifyCreateTweetResponse(429, body);
    expect(r.accepted).toBe(false);
    expect(r.error).toContain('HTTP 429');
    expect(r.error).toContain('Rate limit exceeded');
  });

  it('rejects a 500 with a non-JSON body by surfacing a snippet (error path)', () => {
    const r = classifyCreateTweetResponse(500, 'Internal Server Error');
    expect(r.accepted).toBe(false);
    expect(r.error).toContain('HTTP 500');
  });

  it('throws TypeError when status is not an integer (error path)', () => {
    expect(() => classifyCreateTweetResponse('200' as unknown as number, '')).toThrow(TypeError);
  });
});

describe('classifySubmitState', () => {
  it('returns "pending" for the in-flight compose state (the old false-positive case)', () => {
    // This is the EXACT signature the old isSilentRejectionState returned
    // true for — dialog open, editor holds text, no alert. The new classifier
    // correctly returns 'pending' so the caller keeps waiting for X's 3-8s
    // chunked-media finalization instead of throwing a false rejection.
    const diag = {
      url: 'https://x.com/compose/post',
      editorChars: 70,
      attachmentCount: 1,
      alerts: [],
    };
    expect(classifySubmitState(diag)).toBe('pending');
  });

  it('returns "submitted" when the success toast is visible (happy path)', () => {
    const diag = {
      url: 'https://x.com/compose/post',
      editorChars: 0,
      attachmentCount: 0,
      alerts: [],
      hasToast: true,
    };
    expect(classifySubmitState(diag)).toBe('submitted');
  });

  it('returns "submitted" when navigated to a /status/{id} permalink (happy path)', () => {
    const diag = {
      url: 'https://x.com/me/status/9999',
      editorChars: 0,
      attachmentCount: 0,
      alerts: [],
    };
    expect(classifySubmitState(diag)).toBe('submitted');
  });

  it('returns "submitted" when the dialog closed and URL is /home (X closed after post)', () => {
    const diag = {
      url: 'https://x.com/home',
      editorChars: 0,
      attachmentCount: 0,
      alerts: [],
    };
    expect(classifySubmitState(diag)).toBe('submitted');
  });

  it('returns "rejected-duplicate" when the "already said that" alert is visible', () => {
    const diag = {
      url: 'https://x.com/compose/post',
      editorChars: 70,
      attachmentCount: 1,
      alerts: ['Whoops! You already said that.'],
    };
    expect(classifySubmitState(diag)).toBe('rejected-duplicate');
  });

  it('returns "rejected-duplicate" when the duplicate text is in bodyTail', () => {
    const diag = {
      url: 'https://x.com/compose/post',
      editorChars: 70,
      attachmentCount: 1,
      alerts: [],
      bodyTail: 'Whoops! You already said that.',
    };
    expect(classifySubmitState(diag)).toBe('rejected-duplicate');
  });

  it('returns "pending" on null/undefined input (error path)', () => {
    expect(classifySubmitState(null as unknown as undefined)).toBe('pending');
    expect(classifySubmitState(undefined as unknown as undefined)).toBe('pending');
  });

  it('returns "pending" when an unrelated alert is visible (X showed a non-duplicate error)', () => {
    const diag = {
      url: 'https://x.com/compose/post',
      editorChars: 70,
      attachmentCount: 1,
      alerts: ['Something went wrong. Try again.'],
    };
    expect(classifySubmitState(diag)).toBe('pending');
  });
});

describe('CREATE_TWEET_RE', () => {
  it('matches the CreateTweet endpoint (happy)', () => {
    expect(CREATE_TWEET_RE.test('https://api.x.com/graphql/abc/CreateTweet')).toBe(true);
  });

  it('matches the CreateNote endpoint with query string (happy)', () => {
    expect(CREATE_TWEET_RE.test('https://api.x.com/graphql/abc/CreateNote?tag=client')).toBe(true);
  });

  it('matches the CreatePost endpoint (X 2025+ rename, happy)', () => {
    expect(CREATE_TWEET_RE.test('https://api.x.com/graphql/abc/CreatePost')).toBe(true);
  });

  it('does not match unrelated GraphQL endpoints (edge)', () => {
    expect(CREATE_TWEET_RE.test('https://api.x.com/graphql/abc/HomeTimeline')).toBe(false);
  });

  it('does not match a similarly-named endpoint like CreateTweetDraft (edge)', () => {
    expect(CREATE_TWEET_RE.test('https://api.x.com/graphql/abc/CreateTweetDraft')).toBe(false);
  });
});

// --- v5: media upload pipeline observability + gating ---

describe('MEDIA_UPLOAD_RE', () => {
  it('matches upload.x.com host URLs (X current, happy)', () => {
    expect(MEDIA_UPLOAD_RE.test('https://upload.x.com/i/media/upload.json?command=INIT')).toBe(true);
  });

  it('matches upload.twitter.com host URLs (legacy host, happy)', () => {
    expect(MEDIA_UPLOAD_RE.test('https://upload.twitter.com/i/media/upload.json')).toBe(true);
  });

  it('matches /media/upload style paths on other hosts (edge)', () => {
    expect(MEDIA_UPLOAD_RE.test('https://abs.x.com/media/upload/complete')).toBe(true);
  });

  it('does not match the CreateTweet GraphQL endpoint (edge — must not double-count)', () => {
    expect(MEDIA_UPLOAD_RE.test('https://x.com/graphql/abc/CreateTweet')).toBe(false);
  });

  it('does not match unrelated traffic like HomeTimeline (edge)', () => {
    expect(MEDIA_UPLOAD_RE.test('https://x.com/graphql/abc/HomeTimeline')).toBe(false);
  });

  it('does not match media *viewing* paths (pbs.twimg.com image CDN, edge)', () => {
    expect(MEDIA_UPLOAD_RE.test('https://pbs.twimg.com/media/abc?format=jpg')).toBe(false);
  });
});

describe('classifyMediaUpload', () => {
  const t = (ts: number): MediaUploadEvent[] => ([
    { ts, kind: 'request', method: 'POST', url: 'https://upload.x.com/i/media/upload.json?command=INIT' },
  ]);

  it('returns not-started on an empty event list (happy: no media traffic)', () => {
    expect(classifyMediaUpload([])).toEqual({ state: 'not-started' });
  });

  it('returns not-started on null/undefined input (error path)', () => {
    expect(classifyMediaUpload(null as unknown as MediaUploadEvent[])).toEqual({ state: 'not-started' });
  });

  it('classifies a request-only history as in-flight (the 12/08 stall signature)', () => {
    const state = classifyMediaUpload(t(100));
    expect(state.state).toBe('in-flight');
    if (state.state === 'in-flight') expect(state.requests).toBe(1);
  });

  it('classifies a completed upload response (media_id + succeeded) as done (happy)', () => {
    const events: MediaUploadEvent[] = [
      { ts: 100, kind: 'request', method: 'POST', url: 'https://upload.x.com/i/media/upload.json?command=INIT' },
      {
        ts: 400,
        kind: 'response',
        method: 'POST',
        url: 'https://upload.x.com/i/media/upload.json?command=INIT',
        status: 200,
        body: JSON.stringify({
          media_id_string: '1912345678901234567',
          processing_info: { state: 'succeeded', check_after_secs: null },
        }),
      },
    ];
    const state = classifyMediaUpload(events);
    expect(state).toEqual({ state: 'done', mediaId: '1912345678901234567', requests: 1 });
  });

  it('classifies a 4xx response as failed with the HTTP status in the reason (X rejected the upload)', () => {
    const events: MediaUploadEvent[] = [
      { ts: 100, kind: 'request', method: 'POST', url: 'https://upload.x.com/i/media/upload.json?command=INIT' },
      {
        ts: 300,
        kind: 'response',
        method: 'POST',
        url: 'https://upload.x.com/i/media/upload.json?command=INIT',
        status: 400,
        body: '{"errors":[{"code":93,"message":"media type is invalid"}]}',
      },
    ];
    const state = classifyMediaUpload(events);
    expect(state.state).toBe('failed');
    if (state.state === 'failed') {
      expect(state.reason).toContain('HTTP 400');
      expect(state.reason).toContain('upload.json');
    }
  });

  it('classifies processing_info.state=failed as failed — X server-side media rejection (the real "image rejected" case)', () => {
    const events: MediaUploadEvent[] = [
      { ts: 100, kind: 'request', method: 'POST', url: 'https://upload.x.com/i/media/upload.json?command=INIT' },
      {
        ts: 400,
        kind: 'response',
        method: 'POST',
        url: 'https://upload.x.com/i/media/upload.json?command=INIT',
        status: 200,
        body: JSON.stringify({
          media_id_string: '1912345678901234567',
          processing_info: { state: 'failed', error: { name: 'InvalidMedia', message: 'Unsupported format' } },
        }),
      },
    ];
    const state = classifyMediaUpload(events);
    expect(state.state).toBe('failed');
    if (state.state === 'failed') {
      expect(state.reason).toContain('InvalidMedia');
    }
  });

  it('done beats failed when both appear — X retries internally, a later completing response wins (edge)', () => {
    const events: MediaUploadEvent[] = [
      { ts: 100, kind: 'request', method: 'POST', url: 'https://upload.x.com/i/media/upload.json?command=INIT' },
      {
        ts: 300,
        kind: 'response',
        method: 'POST',
        url: 'https://upload.x.com/i/media/upload.json?command=INIT',
        status: 400,
        body: '{"request":"failed to process"}',
      },
      { ts: 500, kind: 'request', method: 'POST', url: 'https://upload.x.com/i/media/upload.json?command=INIT' },
      {
        ts: 700,
        kind: 'response',
        method: 'POST',
        url: 'https://upload.x.com/i/media/upload.json?command=INIT',
        status: 200,
        body: JSON.stringify({ media_id_string: '999', processing_info: { state: 'succeeded' } }),
      },
    ];
    expect(classifyMediaUpload(events).state).toBe('done');
  });

  it('a 200 response with no media_id does NOT count as done (edge: non-upload JSON on the pipeline host)', () => {
    const events: MediaUploadEvent[] = [
      { ts: 100, kind: 'request', method: 'GET', url: 'https://upload.x.com/health' },
      { ts: 200, kind: 'response', method: 'GET', url: 'https://upload.x.com/health', status: 200, body: '{"ok":true}' },
    ];
    expect(classifyMediaUpload(events).state).toBe('in-flight');
  });
});

describe('sizeAwareUploadWindowMs', () => {
  it('returns the 20s floor for 0 / invalid bytes (edge)', () => {
    expect(sizeAwareUploadWindowMs(0)).toBe(UPLOAD_WINDOW_MIN_MS);
    expect(sizeAwareUploadWindowMs(-1)).toBe(UPLOAD_WINDOW_MIN_MS);
    expect(sizeAwareUploadWindowMs(NaN)).toBe(UPLOAD_WINDOW_MIN_MS);
  });

  it('returns the 20s floor for files up to 25KB (happy: tiny media class)', () => {
    expect(sizeAwareUploadWindowMs(25_000)).toBe(UPLOAD_WINDOW_MIN_MS);
  });

  it('27KB (the smallest successful production class) gets 21s — the floor absorbs the first upload-second', () => {
    // ceil(27000/25000)=2, minus the first (absorbed by the floor) → 20s + 1s.
    expect(sizeAwareUploadWindowMs(27_000)).toBe(21_000);
  });

  it('scales with size — the 152KB incident file gets a longer window (the production case)', () => {
    const w = sizeAwareUploadWindowMs(152_224);
    expect(w).toBeGreaterThan(UPLOAD_WINDOW_MIN_MS);
    // ceil(152224/25000)=7, minus the first (absorbed by the floor) → 20s + 6s = 26s.
    expect(w).toBe(26_000);
  });

  it('is capped at 120s for pathological sizes (edge: non-functional bound)', () => {
    expect(sizeAwareUploadWindowMs(500 * 1024 * 1024)).toBe(UPLOAD_WINDOW_MAX_MS);
  });

  it('is monotonic in size (property: bigger media never gets a shorter window)', () => {
    let prev = 0;
    for (let bytes = 0; bytes <= 300_000; bytes += 10_000) {
      const w = sizeAwareUploadWindowMs(bytes);
      expect(w).toBeGreaterThanOrEqual(prev);
      prev = w;
    }
  });
});

describe('summarizeMediaPipeline', () => {
  it('reports the no-traffic case explicitly (edge: observability gap)', () => {
    expect(summarizeMediaPipeline([])).toContain('no media upload traffic observed');
  });

  it('formats request and response events with method, status and timing (happy)', () => {
    const events: MediaUploadEvent[] = [
      { ts: 120, kind: 'request', method: 'POST', url: 'https://upload.x.com/i/media/upload.json?command=INIT&x=1' },
      {
        ts: 300,
        kind: 'response',
        method: 'POST',
        url: 'https://upload.x.com/i/media/upload.json?command=INIT&x=1',
        status: 200,
        body: '{"media_id_string":"999","processing_info":{"state":"succeeded"}}',
      },
    ];
    const s = summarizeMediaPipeline(events);
    expect(s).toContain('2 events');
    expect(s).toContain('[+120ms] → POST https://upload.x.com/i/media/upload.json');
    expect(s).toContain('[+300ms] ← POST https://upload.x.com/i/media/upload.json 200');
    expect(s).not.toContain('?command=INIT&x=1'); // query strings stripped
  });

  it('bounds the output to maxEvents lines (edge: log flood prevention)', () => {
    const events: MediaUploadEvent[] = Array.from({ length: 30 }, (_, i) => ({
      ts: i * 10,
      kind: 'request' as const,
      method: 'POST',
      url: `https://upload.x.com/i/media/upload.json?command=APPEND&i=${i}`,
    }));
    const s = summarizeMediaPipeline(events, 8);
    expect(s).toContain('30 events');
    expect(s).toContain('+22 more');
    // The 9th event must not appear.
    expect(s).not.toContain('?command=APPEND&i=8');
  });
});

// ---------------------------------------------------------------------------
// v12 — headfulUserAgent. Regression: the 12/10 3:07 PM incident (all 3
// attempts, errorClass=NETWORK, net::ERR_HTTP_RESPONSE_CODE_FAILURE /
// HTTP 403 "Access to x.com was denied") was caused by the headless
// Chromium's default UA containing the literal "Headless" token, which
// x.com's edge hard-blocks. Verified by direct A/B/C probes: HeadlessChrome
// UA → 403; normal Chrome UA → HTTP 200, same IP, same second.
// ---------------------------------------------------------------------------
describe('headfulUserAgent', () => {
  it('contains the real binary version and never the Headless token (happy: the v12 fix)', () => {
    const ua = headfulUserAgent('143.0.7499.4');
    expect(ua).toBe(
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.7499.4 Safari/537.36',
    );
    expect(ua).not.toMatch(/Headless/i);
  });

  it('stays honest about the platform (X11; Linux) — no fake Windows/Win64 claim (edge: TLS mismatch)', () => {
    const ua = headfulUserAgent('130.0.0.0');
    expect(ua).toContain('X11; Linux x86_64');
    expect(ua).not.toContain('Windows');
    expect(ua).not.toContain('Win64');
  });

  it('updates with the binary version — never goes stale like the hardcoded Chrome/130 (edge: version drift)', () => {
    const a = headfulUserAgent('120.0.0.0');
    const b = headfulUserAgent('145.0.0.0');
    expect(a).toContain('Chrome/120.0.0.0');
    expect(b).toContain('Chrome/145.0.0.0');
    expect(a).not.toBe(b);
  });

  it('throws TypeError on non-string version (error path)', () => {
    expect(() => headfulUserAgent(undefined as unknown as string)).toThrow(TypeError);
  });
});
