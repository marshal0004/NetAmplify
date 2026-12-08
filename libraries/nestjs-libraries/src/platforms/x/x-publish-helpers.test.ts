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
