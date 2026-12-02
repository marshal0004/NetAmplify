// /home/z/my-project/NetAmplify/libraries/nestjs-libraries/src/ai/ai.service.ts
// NetAmplify — AiService (Gemini REST via native fetch — no new deps).
//
// Two pipelines:
//   1. generatePerPlatformContent(): VLM (analyze uploaded image) → LLM
//      (write unique copy per selected platform). Returns a map
//      { platform: { body, tags } } so each PostTarget can carry its OWN
//      AI-written copy at publish time.
//   2. suggestSchedule(): LLM picks an optimal posting time for the given
//      platforms + content, based on platform best-practice windows.
//
// Why native fetch (not @google/generative-ai):
//   - CLAUDE.md Rule 2: "NEVER install a new dependency without asking." The
//     REST endpoint is stable, well-documented, and Node 20 has fetch built in
//     (the locked tech stack mandates native fetch over axios). One HTTP call
//     per stage, JSON in/out — a 200-line service beats a new dep + version
//     lock.
//   - The VLM stage sends inline_data (base64 image bytes) to
//     gemini-2.0-flash; the LLM stage sends a text prompt to the same model.
//     Both are standard generateContent calls.
//
// GEMINI_API_KEY must be set in .env. If it's missing, generatePerPlatformContent
// + suggestSchedule throw ServiceError('VALIDATION', ...) with a clear message
// the UI surfaces ("Set GEMINI_API_KEY to enable AI content generation").

import { Injectable, Logger } from '@nestjs/common';
import { readLocalUploadFile } from '../services/uploads-dir';
import { ServiceError } from '../services/error.mapper';
import type { Platform } from '@prisma/client';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** One AI-written post for a single platform. */
export interface AiPlatformContent {
  /** The post body (caption/tweet/text), no title prefix — already tailored. */
  body: string;
  /** Hashtag tokens WITHOUT the leading '#', e.g. ['buildinpublic', 'webdev']. */
  tags: string[];
}

/** Map of platform enum value → AI content. One entry per requested platform. */
export type AiContentMap = Partial<Record<Platform, AiPlatformContent>>;

/** Input to generatePerPlatformContent. */
export interface GenerateAiContentInput {
  /** PostCard title — the headline the user wrote. */
  title: string;
  /** PostCard description (may contain HTML from the TipTap editor). */
  description: string;
  /** Local media URLs (/uploads/...) to feed the VLM. */
  mediaUrls: string[];
  /** Selected platforms (enum values) to generate copy for. */
  platforms: Platform[];
}

/** Result of suggestSchedule. */
export interface ScheduleSuggestion {
  /** ISO datetime string in the future. */
  scheduledAt: string;
  /** Human-readable rationale (shown to the user in Dialog #2). */
  rationale: string;
}

// ---------------------------------------------------------------------------
// Gemini REST client (native fetch)
// ---------------------------------------------------------------------------

/**
 * The Gemini model to call. Overridable via GEMINI_MODEL so a model
 * deprecation (Google retires old versions regularly — gemini-2.0-flash was
 * removed in favor of gemini-3.8-flash) never requires a code change: just
 * set GEMINI_MODEL in .env.
 *
 * gemini-3.8-flash is the current fast multimodal model (text + image input),
 * which is what the VLM + LLM stages need.
 */
const GEMINI_MODEL_DEFAULT = 'gemini-3.8-flash';
const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

function resolveGeminiModel(): string {
  return (process.env.GEMINI_MODEL || GEMINI_MODEL_DEFAULT).trim();
}

/**
 * Per-request timeout in ms. Default 30s covers a normal VLM (image) call
 * (typically 10–25s) while still failing fast on a stalled connection.
 * Override via GEMINI_TIMEOUT_MS for slow networks or large image inputs.
 */
const GEMINI_TIMEOUT_MS_DEFAULT = 30_000;
function resolveGeminiTimeoutMs(): number {
  const raw = Number(process.env.GEMINI_TIMEOUT_MS);
  return Number.isFinite(raw) && raw > 0 ? raw : GEMINI_TIMEOUT_MS_DEFAULT;
}

/**
 * Max attempts per call (1 = no retry). Default 3 = initial try + 2 retries.
 * Google's free tier regularly returns 429 (rate limit) and 503 (model
 * overloaded — "Spikes in demand are usually temporary. Please try again
 * later"), and a single 503 would otherwise fail the whole generate-ai-content
 * request. Retrying with backoff absorbs that transient load.
 */
const GEMINI_MAX_ATTEMPTS_DEFAULT = 3;
function resolveGeminiMaxAttempts(): number {
  const raw = Number(process.env.GEMINI_MAX_ATTEMPTS);
  return Number.isFinite(raw) && raw >= 1 ? Math.floor(raw) : GEMINI_MAX_ATTEMPTS_DEFAULT;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

interface GeminiTextPart {
  text: string;
}
interface GeminiInlineDataPart {
  inlineData: { mimeType: string; data: string };
}
type GeminiPart = GeminiTextPart | GeminiInlineDataPart;

interface GeminiGenerateRequest {
  contents: Array<{
    role: 'user' | 'model';
    parts: GeminiPart[];
  }>;
  generationConfig?: {
    temperature?: number;
    maxOutputTokens?: number;
    responseMimeType?: string;
  };
}

interface GeminiGenerateResponse {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string }> };
    finishReason?: string;
  }>;
  promptFeedback?: { blockReason?: string };
  error?: { message?: string };
}

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);

  private get apiKey(): string {
    const key = process.env.GEMINI_API_KEY || '';
    if (!key) {
      throw new ServiceError(
        'VALIDATION_ERROR',
        'GEMINI_API_KEY is not set. Add it to your .env file (see the Gemini API key guide in the README) to enable AI content generation.',
      );
    }
    return key;
  }

  /**
   * Core Gemini call with automatic retry on transient failures
   * (429 rate-limit, 503 model-overloaded, network errors). Google's free
   * tier regularly returns 503 ("Spikes in demand are usually temporary.
   * Please try again later"); without retry a single 503 fails the whole
   * generate-ai-content request. Exponential backoff: 1s, 2s, 4s, ...
   */
  private async callGemini(
    parts: GeminiPart[],
    opts: { temperature?: number; maxOutputTokens?: number; json?: boolean } = {},
  ): Promise<string> {
    const maxAttempts = resolveGeminiMaxAttempts();
    let lastErr: ServiceError | null = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        return await this.callGeminiOnce(parts, opts);
      } catch (e) {
        if (!(e instanceof ServiceError)) throw e;
        // Only retry transient failures: 429, 503, timeouts, and network
        // errors. Non-retryable (404 model gone, 400 geo-block, 400 bad key,
        // prompt blocked, empty response) surface immediately.
        const retryable =
          e.code === 'INTERNAL' &&
          (/timed out|Could not reach|503|UNAVAILABLE|429|rate limit/i.test(
            e.message,
          ) ||
            /high demand|temporarily|please try again/i.test(e.message));
        if (!retryable || attempt === maxAttempts) throw e;
        lastErr = e;
        const backoffMs = 1000 * Math.pow(2, attempt - 1); // 1s, 2s, 4s, ...
        await sleep(backoffMs);
      }
    }
    // Unreachable — loop either returns or throws — but keep TS happy.
    throw lastErr ?? new ServiceError('INTERNAL', 'Gemini call failed.');
  }

  /**
   * Single Gemini attempt. Sends a generateContent request + returns the text
   * response. Throws ServiceError on any failure (network, blocked prompt,
   * empty response) so callGemini can decide retry vs. surface.
   */
  private async callGeminiOnce(
    parts: GeminiPart[],
    opts: { temperature?: number; maxOutputTokens?: number; json?: boolean } = {},
  ): Promise<string> {
    const url = `${GEMINI_BASE}/${resolveGeminiModel()}:generateContent?key=${encodeURIComponent(this.apiKey)}`;
    const body: GeminiGenerateRequest = {
      contents: [{ role: 'user', parts }],
      generationConfig: {
        temperature: opts.temperature ?? 0.8,
        maxOutputTokens: opts.maxOutputTokens ?? 2048,
        ...(opts.json ? { responseMimeType: 'application/json' } : {}),
      },
    };

    let resp: Response;
    const timeoutMs = resolveGeminiTimeoutMs();
    try {
      resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        // Native Node fetch (Node 18+) supports AbortSignal.timeout, which
        // aborts the whole request (connect + body) after ms. Without this,
        // a stalled connection (silent geo-block, dropped TCP, hung upstream)
        // waits forever — the request hangs with no response, which is what
        // users see as "stuck, no output".
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      // AbortError name is 'TimeoutError' for AbortSignal.timeout in newer Node,
      // 'AbortError' otherwise — normalize both to a clear timeout message.
      const isTimeout =
        e instanceof Error &&
        (e.name === 'TimeoutError' || e.name === 'AbortError');
      if (isTimeout) {
        throw new ServiceError(
          'INTERNAL',
          `Gemini API request timed out after ${timeoutMs}ms. ` +
            `This usually means the network can't reach ` +
            `generativelanguage.googleapis.com (firewall/geo-block) or ` +
            `Google is slow. Check connectivity and GEMINI_API_KEY, ` +
            `or raise GEMINI_TIMEOUT_MS.`,
        );
      }
      throw new ServiceError(
        'INTERNAL',
        `Could not reach the Gemini API: ${e instanceof Error ? e.message : String(e)}`,
      );
    }

    let data: GeminiGenerateResponse | null = null;
    try {
      data = (await resp.json()) as GeminiGenerateResponse;
    } catch {
      // non-JSON body
    }

    if (!resp.ok) {
      const msg =
        data?.error?.message || `Gemini API returned HTTP ${resp.status}`;
      // Surface actionable guidance for the two most common failures:
      //   404 — the configured model was retired (Google deprecates old model
      //         versions often). Tell the user to set GEMINI_MODEL.
      //   400 "User location is not supported" — Google AI Studio is blocked
      //         in the caller's region. Suggest a VPN/proxy or Vertex AI.
      if (resp.status === 404) {
        throw new ServiceError(
          'VALIDATION_ERROR',
          `Gemini model "${resolveGeminiModel()}" is not available. ` +
            `Set GEMINI_MODEL in your .env to a current model (e.g. ` +
            `gemini-3.8-flash). Original error: ${msg}`,
        );
      }
      if (resp.status === 400 && /location is not supported/i.test(msg)) {
        throw new ServiceError(
          'VALIDATION_ERROR',
          `The Gemini API is not available from this server's region ` +
            `(Google AI Studio geo-restriction). Run the backend from a ` +
            `supported region, route it through a VPN/proxy, or use a ` +
            `Vertex AI key instead. Original error: ${msg}`,
        );
      }
      // Transient overload / rate-limit — retryable by callGemini. Google's
      // own message: "This model is currently experiencing high demand. Spikes
      // in demand are usually temporary. Please try again later."
      if (resp.status === 429 || resp.status === 503) {
        throw new ServiceError(
          'INTERNAL',
          `Gemini is temporarily unavailable (HTTP ${resp.status}): ${msg}`,
        );
      }
      throw new ServiceError(
        resp.status >= 400 && resp.status < 500 ? 'VALIDATION_ERROR' : 'INTERNAL',
        `Gemini error: ${msg}`,
      );
    }

    if (data?.promptFeedback?.blockReason) {
      throw new ServiceError(
        'VALIDATION_ERROR',
        `Gemini blocked the request: ${data.promptFeedback.blockReason}`,
      );
    }

    const text = data?.candidates?.[0]?.content?.parts
      ?.map((p) => p.text || '')
      .join('') || '';

    if (!text.trim()) {
      throw new ServiceError(
        'INTERNAL',
        'Gemini returned an empty response. Try again.',
      );
    }
    return text;
  }

  // -------------------------------------------------------------------------
  // VLM: analyze the uploaded image(s) → a structured description
  // -------------------------------------------------------------------------

  private async analyzeImages(
    mediaUrls: string[],
  ): Promise<string | null> {
    if (!mediaUrls.length) return null;

    const parts: GeminiPart[] = [
      {
        text:
          'You are a social-media content analyst. Describe the attached image(s) ' +
          'in 4-6 short bullet points: the subject, the mood, key visual elements, ' +
          'colors, and any text/logos visible. Be concrete and factual — this ' +
          'description will be used to write platform-specific social posts. ' +
          'Do NOT write the posts themselves; only describe what you see.',
      },
    ];

    let attached = 0;
    // Dedupe — the postcards controller sends imageUrl + mediaUrls, which
    // usually share the first file (the composer sets imageUrl = mediaUrls[0]).
    // Without dedupe the same image gets base64'd into the prompt twice.
    for (const url of [...new Set(mediaUrls)].slice(0, 4)) {
      // Two ways to get the bytes:
      //   1. Local /uploads file (STORAGE_PROVIDER=local / dev ngrok flow)
      //   2. HTTP download for remote URLs — with STORAGE_PROVIDER=s3 the
      //      PostCard stores Supabase/S3 public URLs, which readLocalUploadFile
      //      always returns null for. Without this fallback the VLM stage was
      //      silently skipped for every S3-backed upload ("no locally-readable
      //      images"), so the image never influenced the generated copy.
      //      Same pattern XCookieAdapter already uses to attach media.
      const local = readLocalUploadFile(url);
      const remote = local ? null : await this.fetchRemoteMedia(url);
      const buf = local ?? remote?.buffer;
      const mime = remote?.mime ?? this.guessMime(url);
      if (!buf || !mime) continue;
      parts.push({
        inlineData: { mimeType: mime, data: buf.toString('base64') },
      });
      attached += 1;
    }

    if (attached === 0) {
      this.logger.warn(
        `analyzeImages: no locally-readable images out of ${mediaUrls.length} URLs — skipping VLM stage`,
      );
      return null;
    }

    try {
      return await this.callGemini(parts, { temperature: 0.4, maxOutputTokens: 512 });
    } catch (e) {
      // The VLM stage is an ENRICHMENT — if it fails, the LLM can still write
      // copy from the title + description. Log + degrade gracefully.
      this.logger.warn(
        `VLM stage failed (${e instanceof Error ? e.message : String(e)}); continuing with text only`,
      );
      return null;
    }
  }

  private guessMime(url: string): string | null {
    const clean = url.split(/[?#]/)[0].toLowerCase();
    if (clean.endsWith('.jpg') || clean.endsWith('.jpeg')) return 'image/jpeg';
    if (clean.endsWith('.png')) return 'image/png';
    if (clean.endsWith('.gif')) return 'image/gif';
    if (clean.endsWith('.webp')) return 'image/webp';
    return null;
  }

  /**
   * Download a remote media URL (S3/Supabase public bucket, ngrok /uploads
   * tunnel, etc.) into a Buffer so the VLM can analyze it. Returns the bytes
   * + the MIME type (from the response Content-Type, falling back to the URL
   * extension) or null on ANY failure — analyzeImages degrades to text-only
   * generation when this returns null, by design.
   */
  private async fetchRemoteMedia(
    url: string,
  ): Promise<{ buffer: Buffer; mime: string } | null> {
    if (!/^https?:\/\//i.test(url)) return null;
    try {
      const resp = await fetch(url, {
        // Fail fast — a slow bucket must not stall the whole AI generation.
        signal: AbortSignal.timeout(15_000),
        headers: {
          // Supabase storage ignores this; ngrok-free needs it to skip its
          // "Visit Site" interstitial, which would return an HTML page.
          'ngrok-skip-browser-warning': 'true',
        },
      });
      if (!resp.ok) {
        this.logger.warn(
          `analyzeImages: HTTP ${resp.status} downloading media ${url}`,
        );
        return null;
      }
      const mime =
        resp.headers.get('content-type')?.split(';')[0]?.trim() ||
        this.guessMime(url) ||
        '';
      if (!mime.startsWith('image/')) return null;
      // Gemini inline_data limit is ~20MB per part — stay well under it.
      const ab = await resp.arrayBuffer();
      if (ab.byteLength === 0 || ab.byteLength > 15 * 1024 * 1024) {
        this.logger.warn(
          `analyzeImages: media ${url} skipped (${ab.byteLength} bytes)`,
        );
        return null;
      }
      return { buffer: Buffer.from(ab), mime };
    } catch (e) {
      this.logger.warn(
        `analyzeImages: download failed for ${url}: ${
          e instanceof Error ? e.message : String(e)
        }`,
      );
      return null;
    }
  }

  // -------------------------------------------------------------------------
  // LLM: write unique copy per platform
  // -------------------------------------------------------------------------

  /**
   * The full VLM→LLM pipeline. Returns one { body, tags } per platform.
   *
   * Strategy: a SINGLE Gemini call with a JSON response asking for ALL
   * platforms at once (cheaper + faster than N parallel calls, and the model
   * can contrast the platforms against each other for tone). The platform
   * guidance is baked into the prompt per platform id.
   */
  async generatePerPlatformContent(
    input: GenerateAiContentInput,
  ): Promise<AiContentMap> {
    if (!input.platforms.length) {
      throw new ServiceError('VALIDATION_ERROR', 'No platforms selected');
    }

    const imageDescription = await this.analyzeImages(input.mediaUrls);
    const cleanDescription = this.stripHtml(input.description);

    const platformGuidance = input.platforms
      .map((p) => `- ${p}: ${this.platformGuidance(p)}`)
      .join('\n');

    const prompt =
      `You are an expert social-media copywriter. Write a UNIQUE post for EACH ` +
      `of the following platforms, tailored to that platform's style, length, ` +
      `and audience. Do NOT copy-paste the same text across platforms.\n\n` +
      `USER'S DRAFT\n` +
      `Title: ${input.title}\n` +
      `Description: ${cleanDescription}\n\n` +
      (imageDescription ? `IMAGE ANALYSIS\n${imageDescription}\n\n` : '') +
      `PLATFORMS + GUIDANCE\n${platformGuidance}\n\n` +
      `Return a JSON object with EXACTLY these keys (one per platform id ` +
      `listed above) and no other keys. Each value is { "body": string, ` +
      `"tags": string[] }. Tags are bare tokens WITHOUT the '#'. Respect each ` +
      `platform's character limit in the body. Example shape:\n` +
      `{"TWITTER":{"body":"...","tags":["webdev","buildinpublic"]},` +
      `"LINKEDIN":{"body":"...","tags":["leadership","tech"]}}\n\n` +
      `Return ONLY the JSON object, no markdown fences, no commentary.`;

    const raw = await this.callGemini(
      [{ text: prompt }],
      { temperature: 0.85, maxOutputTokens: 4096, json: true },
    );

    return this.parseContentMap(raw, input.platforms);
  }

  /** Best-practice tone/length guidance per platform, for the prompt. */
  private platformGuidance(platform: Platform): string {
    switch (platform) {
      case 'TWITTER':
      case 'TWITTER_COOKIE':
        return 'X/Twitter: punchy, ≤280 chars, 1-2 hashtags, conversational, hook in the first line';
      case 'LINKEDIN':
        return 'LinkedIn: professional, narrative, ≤3000 chars, max 3 hashtags, thought-leadership tone';
      case 'DISCORD':
        return 'Discord: casual, community-friendly, ≤2000 chars, can use emoji, max 2 hashtags';
      case 'DEVTO':
        return 'Dev.to: developer-focused, markdown allowed, intro hook + value, max 4 tags';
      case 'TELEGRAM':
        return 'Telegram: concise broadcast style, ≤1000 chars, 2-3 hashtags, clean formatting';
      case 'BLUESKY':
        return 'Bluesky: ≤300 chars, friendly/indie tone, 1-2 hashtags, link-friendly';
      case 'FACEBOOK':
        return 'Facebook: warm, story-driven, ≤500 chars works best, 2-3 hashtags';
      case 'INSTAGRAM':
        return 'Instagram: visual-first caption, ≤2200 chars, 5-10 hashtags at the end, emoji-friendly';
      case 'YOUTUBE':
        return 'YouTube: ≤5000 char description, SEO-friendly first 2 lines, 3-5 tags';
      case 'THREADS':
        return 'Threads: conversational, ≤500 chars, 0-2 hashtags, intimate tone';
      default:
        return 'Write an engaging post tailored to this platform';
    }
  }

  /** Parse + validate the LLM's JSON output into a typed map. */
  private parseContentMap(raw: string, platforms: Platform[]): AiContentMap {
    let parsed: unknown;
    try {
      parsed = JSON.parse(this.extractJson(raw));
    } catch {
      throw new ServiceError(
        'INTERNAL',
        'Gemini returned malformed JSON. Try again.',
      );
    }

    if (typeof parsed !== 'object' || parsed === null) {
      throw new ServiceError('INTERNAL', 'Gemini returned a non-object response');
    }

    const result: AiContentMap = {};
    const obj = parsed as Record<string, unknown>;
    for (const p of platforms) {
      const entry = obj[p];
      if (!entry || typeof entry !== 'object') continue;
      const e = entry as Record<string, unknown>;
      const body = typeof e.body === 'string' ? e.body.trim() : '';
      const tags = Array.isArray(e.tags)
        ? e.tags.map((t) => String(t).trim().replace(/^#/, '')).filter(Boolean)
        : [];
      if (body) {
        result[p] = { body, tags };
      }
    }

    if (Object.keys(result).length === 0) {
      throw new ServiceError(
        'INTERNAL',
        'Gemini did not return any usable platform content',
      );
    }
    return result;
  }

  /** Strip a ```json fence if the model ignored responseMimeType. */
  private extractJson(raw: string): string {
    const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
    return (fenced ? fenced[1] : raw).trim();
  }

  private stripHtml(html: string): string {
    return html
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/\s+/g, ' ')
      .trim();
  }

  // -------------------------------------------------------------------------
  // LLM: suggest an optimal posting time
  // -------------------------------------------------------------------------

  /**
   * Ask Gemini for the single best posting time across the given platforms,
   * based on documented engagement windows. Returns an ISO datetime within
   * the next 7 days, in the future.
   */
  async suggestSchedule(
    platforms: Platform[],
    title: string,
  ): Promise<ScheduleSuggestion> {
    if (!platforms.length) {
      throw new ServiceError('VALIDATION_ERROR', 'No platforms selected');
    }

    const now = new Date();
    const isoNow = now.toISOString();
    const tzOffsetMin = -now.getTimezoneOffset(); // JS sign convention

    const prompt =
      `You are a social-media scheduling expert. Pick the SINGLE best time to ` +
      `post the same content to ALL of these platforms at once: ` +
      `${platforms.join(', ')}.\n\n` +
      `Use documented best-practice engagement windows per platform and choose a ` +
      `time that is good for the MAJORITY (e.g. weekday late-morning to early ` +
      `afternoon in the user's local timezone tends to overlap well across ` +
      `X/LinkedIn/Instagram).\n\n` +
      `Post title: "${title}".\n\n` +
      `Current UTC time: ${isoNow}.\n` +
      `The user's local timezone offset is ${tzOffsetMin >= 0 ? '+' : ''}${tzOffsetMin} ` +
      `minutes from UTC. The suggested time MUST be in the future (between 1 hour ` +
      `and 7 days from now) and expressed as an ISO 8601 UTC string.\n\n` +
      `Return ONLY a JSON object: ` +
      `{"scheduledAt":"<ISO 8601 UTC>","rationale":"<1-2 sentence human-readable ` +
      `explanation of why this time, naming the platform(s) it favours>"}. ` +
      `No markdown, no commentary.`;

    const raw = await this.callGemini(
      [{ text: prompt }],
      { temperature: 0.5, maxOutputTokens: 512, json: true },
    );

    let parsed: { scheduledAt?: string; rationale?: string };
    try {
      parsed = JSON.parse(this.extractJson(raw)) as typeof parsed;
    } catch {
      throw new ServiceError('INTERNAL', 'Gemini returned malformed schedule JSON');
    }

    const scheduledAt = parsed.scheduledAt;
    if (!scheduledAt || !Date.parse(scheduledAt)) {
      throw new ServiceError('INTERNAL', 'Gemini returned an invalid scheduledAt');
    }

    // Safety net: if the model returns a past time, push it +24h.
    const asDate = new Date(scheduledAt);
    if (asDate.getTime() <= Date.now()) {
      asDate.setHours(asDate.getHours() + 24);
    }

    return {
      scheduledAt: asDate.toISOString(),
      rationale:
        parsed.rationale?.trim() ||
        'AI-suggested time based on platform engagement best-practices.',
    };
  }
}
