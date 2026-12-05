// /home/z/my-project/netamplify-app/libraries/nestjs-libraries/src/ai/ai.service.test.ts
// NetAmplify — AiService unit tests.
//
// Covers the Z.ai GLM integration added in the VLM rework:
//   - 2-key failover (key #1 fails → retry with key #2)
//   - VLM message structure (assistant prelude + image_url/video_url parts,
//     thinking disabled — the VLM skill's exact pattern)
//   - writer chain: Gemini ok → used; Gemini fails → GLM-4.7-Flash fallback;
//     both fail → ServiceError
//   - VLM degradation: no keys / all keys fail → text-only generation
//   - per-platform title parsing ("" keeps shared, non-empty overrides,
//     tags de-hashed)
//
// All network calls are stubbed on global.fetch — NO real API calls, no
// keys required (vitest.setup.ts scrubs the env).

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { AiService } from './ai.service';

// ---------------------------------------------------------------------------
// fetch stubbing helpers
// ---------------------------------------------------------------------------

type FetchCall = { url: string; init: RequestInit };

let calls: FetchCall[] = [];

/** Queue of responses, one per expected fetch call (popped in order). */
let responseQueue: Array<
  { ok: boolean; status: number; body: unknown } | { throw: Error }
> = [];

function enqueueJson(ok: boolean, status: number, body: unknown) {
  responseQueue.push({ ok, status, body });
}

function enqueueThrow(err: Error) {
  responseQueue.push({ throw: err });
}

function geminiOk(content: string) {
  enqueueJson(true, 200, {
    candidates: [{ content: { parts: [{ text: content }] } }],
  });
}

function zaiOk(content: string) {
  enqueueJson(true, 200, {
    choices: [{ message: { role: 'assistant', content } }],
  });
}

function installFetchStub() {
  calls = [];
  responseQueue = [];
  global.fetch = vi.fn(async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    const next = responseQueue.shift();
    if (!next) throw new Error('Unexpected fetch call (no queued response)');
    if ('throw' in next) throw next.throw;
    return new Response(JSON.stringify(next.body), {
      status: next.status,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as unknown as typeof fetch;
}

// A minimal valid input for generatePerPlatformContent.
const INPUT = {
  title: 'Launch Day',
  summary: 'We shipped v1',
  description: '<p>Big launch post.</p>',
  mediaUrls: [] as string[],
  platforms: ['TWITTER', 'LINKEDIN'] as never[],
};

// A valid per-platform JSON payload from a writer.
const WRITER_JSON = JSON.stringify({
  TWITTER: { title: '', body: 'punchy tweet', tags: ['#ai', 'launch'] },
  LINKEDIN: { title: '', body: 'professional post', tags: [] },
});

describe('AiService', () => {
  let service: AiService;

  beforeEach(() => {
    installFetchStub();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    delete process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_MODEL;
    delete process.env.GEMINI_TIMEOUT_MS;
    delete process.env.GEMINI_MAX_ATTEMPTS;
    delete process.env.ZAI_API_KEY;
    delete process.env.ZAI_API_KEY_2;
    delete process.env.ZAI_VLM_MODEL;
    delete process.env.ZAI_TEXT_MODEL;
    delete process.env.ZAI_BASE_URL;
    delete process.env.ZAI_TIMEOUT_MS;
    delete process.env.ZAI_MAX_ATTEMPTS;
    process.env.GEMINI_API_KEY = 'test-gemini-key';
    service = new AiService();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  // =========================================================================
  // Writer chain
  // =========================================================================

  it('uses Gemini when it succeeds (no Z.ai call)', async () => {
    process.env.ZAI_API_KEY = 'zai-key-1';
    geminiOk(WRITER_JSON);

    const result = await service.generatePerPlatformContent(INPUT);

    // One Gemini call, zero Z.ai calls.
    const zaiCalls = calls.filter((c) => c.url.includes('api.z.ai'));
    const geminiCalls = calls.filter((c) =>
      c.url.includes('generativelanguage.googleapis.com'),
    );
    expect(zaiCalls).toHaveLength(0);
    expect(geminiCalls).toHaveLength(1);
    expect(result.TWITTER).toEqual({
      title: '',
      body: 'punchy tweet',
      tags: ['ai', 'launch'], // '#' stripped
    });
    expect(result.LINKEDIN!.body).toBe('professional post');
  });

  it('the Gemini prompt includes title + summary + description', async () => {
    geminiOk(WRITER_JSON);
    await service.generatePerPlatformContent(INPUT);
    const body = JSON.parse(String(calls[0].init.body)) as {
      contents: Array<{ parts: Array<{ text: string }> }>;
    };
    const prompt = body.contents[0].parts[0].text;
    expect(prompt).toContain('Title: Launch Day');
    expect(prompt).toContain('Summary: We shipped v1');
    expect(prompt).toContain('Description: Big launch post.'); // HTML stripped
  });

  it('falls back to GLM-4.7-flash when Gemini fails (missing key → 500)', async () => {
    process.env.ZAI_API_KEY = 'zai-key-1';
    process.env.ZAI_API_KEY_2 = 'zai-key-2';
    // Gemini: non-retryable 400 (bad request) — failover, no retries.
    enqueueJson(false, 400, { error: { message: 'bad request' } });
    // GLM writer: succeeds on key #1.
    zaiOk(WRITER_JSON);

    const result = await service.generatePerPlatformContent(INPUT);

    const zaiCalls = calls.filter((c) => c.url.includes('api.z.ai'));
    expect(zaiCalls).toHaveLength(1);
    expect(zaiCalls[0].init.headers).toMatchObject({
      Authorization: 'Bearer zai-key-1',
    });
    const req = JSON.parse(String(zaiCalls[0].init.body)) as {
      model: string;
      messages: Array<{ role: string; content: unknown }>;
    };
    expect(req.model).toBe('glm-4.7-flash');
    expect(req.messages[0]).toEqual({
      role: 'assistant',
      content: 'Output only text, no markdown.',
    });
    expect(result.TWITTER!.body).toBe('punchy tweet');
  });

  it('throws when BOTH Gemini and GLM (both keys) fail', async () => {
    process.env.ZAI_API_KEY = 'zai-key-1';
    process.env.ZAI_API_KEY_2 = 'zai-key-2';
    enqueueJson(false, 400, { error: { message: 'gemini down' } });
    // GLM key #1 fails (429), key #2 fails (429).
    enqueueJson(false, 429, { error: { code: '1305', message: 'overloaded' } });
    enqueueJson(false, 429, { error: { code: '1305', message: 'overloaded' } });

    await expect(
      service.generatePerPlatformContent(INPUT),
    ).rejects.toThrow(/All AI writers failed/i);
  });

  it('surfaces the Gemini error when no Z.ai keys are configured', async () => {
    delete process.env.ZAI_API_KEY;
    delete process.env.ZAI_API_KEY_2;
    enqueueJson(false, 400, { error: { message: 'gemini broke' } });

    await expect(
      service.generatePerPlatformContent(INPUT),
    ).rejects.toThrow(/gemini broke/i);
    // Only the Gemini call happened — no Z.ai attempts.
    expect(calls.filter((c) => c.url.includes('api.z.ai'))).toHaveLength(0);
  });

  // =========================================================================
  // Z.ai 2-key failover
  // =========================================================================

  it('fails over to key #2 when key #1 gets a 401 (bad key)', async () => {
    process.env.ZAI_API_KEY = 'zai-key-1';
    process.env.ZAI_API_KEY_2 = 'zai-key-2';
    // Gemini ok — we drive the Z.ai call via the fallback path.
    geminiOk(WRITER_JSON);
    void (await service.generatePerPlatformContent(INPUT));

    // Now drive callZai directly through the fallback path: make Gemini fail.
    calls = [];
    responseQueue = [];
    enqueueJson(false, 400, { error: { message: 'gemini down' } });
    enqueueJson(false, 401, { error: { message: 'invalid key 1' } });
    zaiOk(WRITER_JSON);

    await service.generatePerPlatformContent(INPUT);

    const zaiCalls = calls.filter((c) => c.url.includes('api.z.ai'));
    expect(zaiCalls).toHaveLength(2);
    expect(zaiCalls[0].init.headers).toMatchObject({
      Authorization: 'Bearer zai-key-1',
    });
    expect(zaiCalls[1].init.headers).toMatchObject({
      Authorization: 'Bearer zai-key-2',
    });
    const req = JSON.parse(String(zaiCalls[1].init.body)) as {
      model: string;
    };
    expect(req.model).toBe('glm-4.7-flash');
  });

  it('fails over on network timeout, then succeeds with key #2', async () => {
    process.env.ZAI_API_KEY = 'zai-key-1';
    process.env.ZAI_API_KEY_2 = 'zai-key-2';
    enqueueJson(false, 400, { error: { message: 'gemini down' } });
    enqueueThrow(new Error('This operation was aborted')); // key #1 timeout
    zaiOk(WRITER_JSON); // key #2 succeeds

    const result = await service.generatePerPlatformContent(INPUT);
    expect(result.TWITTER!.body).toBe('punchy tweet');
    const zaiCalls = calls.filter((c) => c.url.includes('api.z.ai'));
    expect(zaiCalls).toHaveLength(2);
  });

  it('respects ZAI_MAX_ATTEMPTS=1 (no failover)', async () => {
    process.env.ZAI_API_KEY = 'zai-key-1';
    process.env.ZAI_API_KEY_2 = 'zai-key-2';
    process.env.ZAI_MAX_ATTEMPTS = '1';
    enqueueJson(false, 400, { error: { message: 'gemini down' } });
    enqueueJson(false, 401, { error: { message: 'invalid key 1' } });

    await expect(
      service.generatePerPlatformContent(INPUT),
    ).rejects.toThrow(/All AI writers failed/i);
    expect(calls.filter((c) => c.url.includes('api.z.ai'))).toHaveLength(1);
  });

  it('throws a clear VALIDATION error when NO keys are set and Gemini is down', async () => {
    delete process.env.GEMINI_API_KEY;
    // No Gemini key → immediate VALIDATION error; no Z.ai keys → surfaced.
    await expect(
      service.generatePerPlatformContent(INPUT),
    ).rejects.toThrow(/GEMINI_API_KEY is not set/i);
  });

  // =========================================================================
  // VLM stage
  // =========================================================================

  it('sends the VLM skill pattern: assistant prelude + image_url data-URL + thinking disabled', async () => {
    process.env.ZAI_API_KEY = 'zai-key-1';
    const input = {
      ...INPUT,
      mediaUrls: ['https://cdn.example.com/photo.jpg'],
    };
    // fetch order: [1] media download, [2] VLM z.ai call, [3] Gemini writer.
    // The download returns REAL image bytes (a minimal JPEG) with the right
    // Content-Type, so the base64 data-URL is non-empty.
    const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    responseQueue.push({
      ok: true,
      status: 200,
      body: jpegBytes,
    });
    calls = [];
    // Re-issue the media download through the real Response path: the stub
    // JSON-stringifies queued bodies, which would corrupt binary. Override
    // just this one response with a binary Response.
    global.fetch = vi.fn(async (url: string | URL, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      const next = responseQueue.shift();
      if (!next) throw new Error('Unexpected fetch call');
      if ('throw' in next) throw next.throw;
      if (next.body instanceof Uint8Array) {
        return new Response(next.body as unknown as BodyInit, {
          status: next.status,
          headers: { 'Content-Type': 'image/jpeg' },
        });
      }
      return new Response(JSON.stringify(next.body), {
        status: next.status,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as unknown as typeof fetch;
    zaiOk('- red product photo\n- bold mood'); // VLM analysis
    geminiOk(WRITER_JSON); // writer

    await service.generatePerPlatformContent(input);

    const zaiCalls = calls.filter((c) => c.url.includes('api.z.ai'));
    expect(zaiCalls).toHaveLength(1);
    const req = JSON.parse(String(zaiCalls[0].init.body)) as {
      model: string;
      messages: Array<{ role: string; content: unknown }>;
      thinking?: { type: string };
    };
    expect(req.model).toBe('glm-4.6v-flash');
    expect(req.thinking).toEqual({ type: 'disabled' });
    expect(req.messages[0]).toEqual({
      role: 'assistant',
      content: 'Output only text, no markdown.',
    });
    const userParts = req.messages[1].content as Array<{
      type: string;
      image_url?: { url: string };
      text?: string;
    }>;
    expect(userParts[0].type).toBe('text');
    expect(userParts[1].type).toBe('image_url');
    expect(userParts[1].image_url!.url).toMatch(/^data:image\/jpeg;base64,/);

    // The writer prompt embeds the VLM description.
    const geminiBody = JSON.parse(String(calls[2].init.body)) as {
      contents: Array<{ parts: Array<{ text: string }> }>;
    };
    expect(geminiBody.contents[0].parts[0].text).toContain(
      'red product photo',
    );
  });

  it('uses video_url with the PUBLIC url for video files', async () => {
    process.env.ZAI_API_KEY = 'zai-key-1';
    process.env.PUBLIC_APP_URL = 'https://public.example.com';
    const input = {
      ...INPUT,
      mediaUrls: ['/uploads/clip.mp4'],
    };
    zaiOk('- demo walkthrough'); // VLM
    geminiOk(WRITER_JSON); // writer

    await service.generatePerPlatformContent(input);

    const zaiCalls = calls.filter((c) => c.url.includes('api.z.ai'));
    expect(zaiCalls).toHaveLength(1);
    const req = JSON.parse(String(zaiCalls[0].init.body)) as {
      messages: Array<{ role: string; content: unknown }>;
    };
    const userParts = req.messages[1].content as Array<{
      type: string;
      video_url?: { url: string };
    }>;
    expect(userParts[1].type).toBe('video_url');
    expect(userParts[1].video_url!.url).toBe(
      'https://public.example.com/uploads/clip.mp4',
    );
  });

  it('degrades to text-only when both Z.ai keys fail on the VLM stage', async () => {
    process.env.ZAI_API_KEY = 'zai-key-1';
    process.env.ZAI_API_KEY_2 = 'zai-key-2';
    const input = {
      ...INPUT,
      mediaUrls: ['/uploads/clip.mp4'],
    };
    process.env.PUBLIC_APP_URL = 'https://public.example.com';
    // VLM key #1 + key #2 both fail.
    enqueueJson(false, 429, { error: { code: '1305', message: 'overloaded' } });
    enqueueJson(false, 429, { error: { code: '1305', message: 'overloaded' } });
    geminiOk(WRITER_JSON); // writer still succeeds

    const result = await service.generatePerPlatformContent(input);
    expect(result.TWITTER!.body).toBe('punchy tweet');
    // Writer prompt has NO media analysis section.
    const geminiBody = JSON.parse(String(calls[2].init.body)) as {
      contents: Array<{ parts: Array<{ text: string }> }>;
    };
    expect(geminiBody.contents[0].parts[0].text).not.toContain(
      'MEDIA ANALYSIS',
    );
  });

  it('degrades to text-only when no Z.ai keys are configured', async () => {
    const input = { ...INPUT, mediaUrls: ['/uploads/pic.jpg'] };
    geminiOk(WRITER_JSON);
    const result = await service.generatePerPlatformContent(input);
    expect(result.TWITTER!.body).toBe('punchy tweet');
    expect(calls.filter((c) => c.url.includes('api.z.ai'))).toHaveLength(0);
  });

  // =========================================================================
  // parseContentMap specifics
  // =========================================================================

  it('keeps a non-empty per-platform title and caps it at 100 chars', async () => {
    const longTitle = 'T'.repeat(150);
    geminiOk(
      JSON.stringify({
        TWITTER: { title: longTitle, body: 'b', tags: [] },
        LINKEDIN: { title: 'A LinkedIn headline', body: 'b2', tags: [] },
      }),
    );
    const result = await service.generatePerPlatformContent(INPUT);
    expect(result.TWITTER!.title).toHaveLength(100);
    expect(result.LINKEDIN!.title).toBe('A LinkedIn headline');
  });

  it('accepts a missing title field (defaults to "")', async () => {
    geminiOk(
      JSON.stringify({
        TWITTER: { body: 'b', tags: [] },
        LINKEDIN: { body: 'b2', tags: [] },
      }),
    );
    const result = await service.generatePerPlatformContent(INPUT);
    expect(result.TWITTER!.title).toBe('');
  });

  it('unwraps a ```json fenced writer response', async () => {
    geminiOk('```json\n' + WRITER_JSON + '\n```');
    const result = await service.generatePerPlatformContent(INPUT);
    expect(result.TWITTER!.body).toBe('punchy tweet');
  });

  it('throws when the writer returns malformed JSON', async () => {
    geminiOk('this is not json at all');
    await expect(
      service.generatePerPlatformContent(INPUT),
    ).rejects.toThrow(/malformed JSON/i);
  });
});
