// /home/z/my-project/NetAmplify/libraries/nestjs-libraries/src/ai/ai.service.ts
// NetAmplify — AiService (Gemini + Z.ai GLM, both via native fetch — no deps).
//
// ONE pipeline:
//   generatePerPlatformContent():
//     Stage 1 (VLM)  — Z.ai GLM-4.6V-Flash (FREE vision model) analyzes the
//                      uploaded image(s)/video(s) → a structured visual
//                      description. Request shape mirrors the VLM skill
//                      exactly: an assistant prelude "Output only text, no
//                      markdown.", then a user message with text + image_url /
//                      video_url content parts, thinking disabled.
//     Stage 2 (LLM)  — Gemini (gemini-3.8-flash) writes unique copy per
//                      platform using the VLM result + title + summary +
//                      description. If Gemini fails, GLM-4.7-Flash (FREE text
//                      model, same Z.ai keys + failover) writes it instead.
//
// Resilience ladder (nothing hard-fails until everything fails):
//   1. VLM ok  → richest prompt → Gemini → (fallback) GLM-4.7-Flash.
//   2. VLM fails (both Z.ai keys) → degrade to text-only generation from
//      title + summary + description. Logged, not surfaced as an error.
//   3. Gemini fails AND GLM-4.7-Flash fails → ServiceError to the caller
//      (the UI shows the toast; the composer still works without AI).
//
// Z.ai key handling: ZAI_API_KEY is tried first; on failure the request is
// retried with ZAI_API_KEY_2 (plain failover — no round-robin). Both keys
// power the VLM stage AND the GLM text fallback.
//
// Why native fetch (not an SDK):
//   - CLAUDE.md Rule 2: "NEVER install a new dependency without asking." Both
//     APIs are OpenAI/Gemini REST-shaped and Node 20 has fetch built in (the
//     locked tech stack mandates native fetch over axios).
//   - The z-ai-web-dev-sdk skill scripts use `createVision`; we reproduce the
//     EXACT request structure (model, message roles, image_url/video_url
//     parts, thinking disabled, base64 data-URLs) against the documented
//     OpenAI-compatible endpoint https://api.z.ai/api/paas/v4/ so the user's
//     own z.ai keys work.
//
// Env (all optional except the keys themselves):
//   ZAI_API_KEY / ZAI_API_KEY_2  — the two z.ai keys (failover pair).
//   ZAI_VLM_MODEL   (default glm-4.6v-flash — FREE vision)
//   ZAI_TEXT_MODEL  (default glm-4.7-flash  — FREE text fallback writer)
//   ZAI_BASE_URL    (default https://api.z.ai/api/paas/v4)
//   ZAI_TIMEOUT_MS  (default 45000 — video analysis can be slow)
//   ZAI_MAX_ATTEMPTS (default 2 — 1 try per key)
//   GEMINI_API_KEY / GEMINI_MODEL / GEMINI_TIMEOUT_MS / GEMINI_MAX_ATTEMPTS
//     (unchanged from the previous Gemini-only implementation)

import { Injectable, Logger } from '@nestjs/common';
import { readLocalUploadFile } from '../services/uploads-dir';
import { ServiceError } from '../services/error.mapper';
import type { Platform } from '@prisma/client';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** One AI-written post for a single platform. */
export interface AiPlatformContent {
  /**
   * Platform-specific title (empty string = fall back to the shared PostCard
   * title). Only YouTube/Dev.to style platforms have a real title field;
   * the model is told to emit "" where a title makes no sense.
   */
  title: string;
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
  /** PostCard summary — the one-line summary the user wrote. */
  summary: string;
  /** PostCard description (may contain HTML from the TipTap editor). */
  description: string;
  /** Media URLs (local /uploads/... or absolute https://...). */
  mediaUrls: string[];
  /** Selected platforms (enum values) to generate copy for. */
  platforms: Platform[];
}

// ---------------------------------------------------------------------------
// Env resolution
// ---------------------------------------------------------------------------

const GEMINI_MODEL_DEFAULT = 'gemini-3.8-flash';
const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

const ZAI_BASE_DEFAULT = 'https://api.z.ai/api/paas/v4';
const ZAI_VLM_MODEL_DEFAULT = 'glm-4.6v-flash'; // FREE ($0 in/out) — vision
const ZAI_TEXT_MODEL_DEFAULT = 'glm-4.7-flash'; // FREE ($0 in/out) — text fallback

function resolveGeminiModel(): string {
  return (process.env.GEMINI_MODEL || GEMINI_MODEL_DEFAULT).trim();
}

function resolveGeminiTimeoutMs(): number {
  const raw = Number(process.env.GEMINI_TIMEOUT_MS);
  return Number.isFinite(raw) && raw > 0 ? raw : 30_000;
}

function resolveGeminiMaxAttempts(): number {
  const raw = Number(process.env.GEMINI_MAX_ATTEMPTS);
  return Number.isFinite(raw) && raw >= 1 ? Math.floor(raw) : 3;
}

function resolveZaiBase(): string {
  return (process.env.ZAI_BASE_URL || ZAI_BASE_DEFAULT).trim().replace(/\/+$/, '');
}

function resolveZaiVlmModel(): string {
  return (process.env.ZAI_VLM_MODEL || ZAI_VLM_MODEL_DEFAULT).trim();
}

function resolveZaiTextModel(): string {
  return (process.env.ZAI_TEXT_MODEL || ZAI_TEXT_MODEL_DEFAULT).trim();
}

function resolveZaiTimeoutMs(): number {
  const raw = Number(process.env.ZAI_TIMEOUT_MS);
  return Number.isFinite(raw) && raw > 0 ? raw : 45_000;
}

/**
 * Z.ai attempts per CALL = one try per configured key. With both keys set
 * that's 2 (key1 then key2 on failure); with one key, 1. Override via
 * ZAI_MAX_ATTEMPTS to cap (e.g. =1 disables failover for testing).
 */
function resolveZaiMaxAttempts(): number {
  const keyCount = zaiKeys().length;
  const raw = Number(process.env.ZAI_MAX_ATTEMPTS);
  const byEnv = Number.isFinite(raw) && raw >= 1 ? Math.floor(raw) : Infinity;
  return Math.max(1, Math.min(byEnv, keyCount || 1));
}

/** The configured z.ai keys, in failover order (key #1 first, then key #2). */
function zaiKeys(): string[] {
  const keys = [process.env.ZAI_API_KEY, process.env.ZAI_API_KEY_2]
    .map((k) => (k || '').trim())
    .filter(Boolean);
  return [...new Set(keys)];
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

// ---------------------------------------------------------------------------
// Gemini REST types
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// Z.ai GLM REST types (OpenAI-compatible chat completions)
// ---------------------------------------------------------------------------

/** Mirrors the VLM skill's VisionMessage content parts. */
type ZaiContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } }
  | { type: 'video_url'; video_url: { url: string } };

interface ZaiMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | ZaiContentPart[];
}

interface ZaiChatRequest {
  model: string;
  messages: ZaiMessage[];
  temperature?: number;
  max_tokens?: number;
  /** GLM "thinking" toggle — the skill always disables it. */
  thinking?: { type: 'enabled' | 'disabled' };
}

interface ZaiChatResponse {
  choices?: Array<{
    message?: { role?: string; content?: string };
    finish_reason?: string;
  }>;
  error?: { code?: string | number; message?: string };
}

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);

  private get geminiApiKey(): string {
    const key = process.env.GEMINI_API_KEY || '';
    if (!key) {
      throw new ServiceError(
        'VALIDATION_ERROR',
        'GEMINI_API_KEY is not set. Add it to your .env file (see the Gemini API key guide in the README) to enable AI content generation.',
      );
    }
    return key;
  }

  /** Z.ai keys configured? (Empty = the VLM + GLM fallback stages disable.) */
  private get hasZaiKeys(): boolean {
    return zaiKeys().length > 0;
  }

  // =========================================================================
  // Stage 1 — VLM: analyze the uploaded image(s)/video(s) via Z.ai GLM
  // =========================================================================

  /**
   * Z.ai GLM chat completion with 2-key failover.
   *
   * Tries key #1 (ZAI_API_KEY); on ANY request failure (network, timeout,
   * HTTP 4xx/5xx, empty response) retries with key #2 (ZAI_API_KEY_2).
   * Throws the LAST error when every key has failed, so callers can decide
   * to degrade (VLM stage) or escalate (GLM text fallback).
   */
  private async callZai(req: ZaiChatRequest): Promise<string> {
    const keys = zaiKeys();
    if (!keys.length) {
      throw new ServiceError(
        'VALIDATION_ERROR',
        'ZAI_API_KEY is not set. Add it to your .env file (a second ZAI_API_KEY_2 enables automatic failover).',
      );
    }
    const maxAttempts = resolveZaiMaxAttempts();
    let lastErr: ServiceError | null = null;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const key = keys[attempt % keys.length];
      try {
        return await this.callZaiOnce(req, key);
      } catch (e) {
        if (!(e instanceof ServiceError)) throw e;
        lastErr = e;
        this.logger.warn(
          `Z.ai call with key #${(attempt % keys.length) + 1} failed ` +
            `(${e.message}); ${attempt + 1 < maxAttempts ? 'failing over to the next key' : 'no keys left'}`,
        );
      }
    }
    throw (
      lastErr ??
      new ServiceError('INTERNAL', 'Z.ai call failed with no keys configured')
    );
  }

  /** Single Z.ai attempt with one specific key. */
  private async callZaiOnce(req: ZaiChatRequest, key: string): Promise<string> {
    const timeoutMs = resolveZaiTimeoutMs();
    let resp: Response;
    try {
      resp = await fetch(`${resolveZaiBase()}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify(req),
        // Abort the whole request (connect + body) after the timeout —
        // video analysis is slow, but a STALLED connection must fail fast
        // so the failover key (or the graceful degrade) can take over.
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      const isTimeout =
        e instanceof Error &&
        (e.name === 'TimeoutError' || e.name === 'AbortError');
      if (isTimeout) {
        throw new ServiceError(
          'INTERNAL',
          `Z.ai API request timed out after ${timeoutMs}ms. Raise ZAI_TIMEOUT_MS or try again.`,
        );
      }
      throw new ServiceError(
        'INTERNAL',
        `Could not reach the Z.ai API: ${e instanceof Error ? e.message : String(e)}`,
      );
    }

    let data: ZaiChatResponse | null = null;
    try {
      data = (await resp.json()) as ZaiChatResponse;
    } catch {
      // non-JSON body
    }

    if (!resp.ok) {
      const msg =
        data?.error?.message || `Z.ai API returned HTTP ${resp.status}`;
      // 401/403 = the key is bad — the failover key may still work.
      // 429 = rate-limited or (code 1305) z.ai-side overload — retry on the
      // other key absorbs a per-key throttle; if z.ai is globally overloaded
      // both keys fail and the caller degrades. 5xx = z.ai-side, same logic.
      throw new ServiceError(
        resp.status >= 400 && resp.status < 500 ? 'VALIDATION_ERROR' : 'INTERNAL',
        `Z.ai error (HTTP ${resp.status}${data?.error?.code ? `, code ${data.error.code}` : ''}): ${msg}`,
      );
    }

    const text = data?.choices?.[0]?.message?.content?.trim() || '';
    if (!text) {
      throw new ServiceError('INTERNAL', 'Z.ai returned an empty response.');
    }
    return text;
  }

  /**
   * Public VLM endpoint for the PWA/bot surface (POST /api/public/v1/ai/vision).
   *
   * Analyzes the given image URL(s) with the same GLM-4.6V-Flash VLM stage the
   * dashboard AI pipeline uses (analyzeMedia), and returns the raw description
   * so a thin client can show it / feed it into caption generation. Unlike the
   * enrichment path this is NOT silent-degrading: the caller asked explicitly
   * for a scan, so a null result is surfaced as an error the PWA can display.
   */
  async describeMedia(mediaUrls: string[]): Promise<{ description: string }> {
    if (!mediaUrls.length) {
      throw new ServiceError(
        'VALIDATION_ERROR',
        'No media provided — send { "imageUrl": "..." } or { "mediaUrls": [...] }',
      );
    }
    const description = await this.analyzeMedia(mediaUrls);
    if (!description) {
      throw new ServiceError(
        'PLATFORM_NOT_CONFIGURED',
        'Image scanning unavailable — check that ZAI_API_KEY is set and the media URL is publicly reachable',
      );
    }
    return { description };
  }

  /**
   * VLM stage — analyze the uploaded media with GLM-4.6V-Flash.
   *
   * Request structure mirrors the VLM skill's createVision call exactly:
   *   messages: [
   *     { role: 'assistant', content: 'Output only text, no markdown.' },
   *     { role: 'user', content: [ {text}, {image_url|video_url} ] },
   *   ],
   *   thinking: { type: 'disabled' }
   *
   * Images → image_url parts (base64 data-URL, the skill's recommended
   * approach). Videos → video_url parts (public https URL — z.ai fetches it
   * server-side; base64 video would exceed request-size limits).
   *
   * Returns null (degrade to text-only) when no keys are set, no media is
   * readable, or every key fails — the VLM is an ENRICHMENT, never a blocker.
   */
  private async analyzeMedia(mediaUrls: string[]): Promise<string | null> {
    if (!mediaUrls.length) return null;
    if (!this.hasZaiKeys) {
      this.logger.warn(
        'analyzeMedia: no ZAI keys configured — skipping VLM stage (text-only generation)',
      );
      return null;
    }

    const parts: ZaiContentPart[] = [
      {
        type: 'text',
        text:
          'You are a social-media content analyst. Describe the attached ' +
          'image(s)/video(s) in 4-6 short bullet points: the subject, the ' +
          'mood, key visual elements, colors, and any text/logos visible. For ' +
          'a video, also summarize the sequence of events and any speech ' +
          'themes. Be concrete and factual — this description will be used to ' +
          'write platform-specific social posts. Do NOT write the posts ' +
          'themselves; only describe what you see.',
      },
    ];

    let attached = 0;
    // Dedupe — the postcards controller sends imageUrl + mediaUrls, which
    // usually share the first file (the composer sets imageUrl = mediaUrls[0]).
    // Without dedupe the same media gets base64'd into the prompt twice.
    for (const url of [...new Set(mediaUrls)].slice(0, 4)) {
      const isVideo = /\.(mp4|avi|mov|webm|mkv|flv)([?#]|$)/i.test(url);
      if (isVideo) {
        // Videos: pass the PUBLIC url — z.ai downloads it server-side.
        // Local relative /uploads paths only work with PUBLIC_APP_URL set;
        // resolvePublicMediaUrl returns null otherwise (skip, don't block).
        const absolute = this.resolvePublicMediaUrl(url);
        if (!absolute) {
          this.logger.warn(
            `analyzeMedia: video ${url} is not publicly resolvable — skipping (set PUBLIC_APP_URL)`,
          );
          continue;
        }
        parts.push({ type: 'video_url', video_url: { url: absolute } });
        attached += 1;
        continue;
      }
      // Images: read the bytes (local file first, HTTP download fallback)
      // and inline as a base64 data-URL — the skill's recommended approach.
      const local = readLocalUploadFile(url);
      const remote = local ? null : await this.fetchRemoteMedia(url);
      const buf = local ?? remote?.buffer;
      const mime = remote?.mime ?? this.guessMime(url);
      if (!buf || !mime) {
        this.logger.warn(
          `analyzeMedia: image ${url} unreadable — skipping this file`,
        );
        continue;
      }
      parts.push({
        type: 'image_url',
        image_url: { url: `data:${mime};base64,${buf.toString('base64')}` },
      });
      attached += 1;
    }

    if (attached === 0) {
      this.logger.warn(
        `analyzeMedia: no analyzable media out of ${mediaUrls.length} URLs — skipping VLM stage`,
      );
      return null;
    }

    // The skill's exact message structure: assistant prelude + user parts,
    // thinking disabled.
    const messages: ZaiMessage[] = [
      {
        role: 'assistant',
        content: 'Output only text, no markdown.',
      },
      {
        role: 'user',
        content: parts,
      },
    ];

    try {
      return await this.callZai({
        model: resolveZaiVlmModel(),
        messages,
        thinking: { type: 'disabled' },
        temperature: 0.4,
        max_tokens: 800,
      });
    } catch (e) {
      // The VLM stage is an ENRICHMENT — if both keys fail, the LLM can
      // still write copy from the title + summary + description.
      // Log + degrade gracefully (this is the designed 2-key failure path).
      this.logger.warn(
        `VLM stage failed on all Z.ai keys (${
          e instanceof Error ? e.message : String(e)
        }); continuing with text only`,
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
   * Resolve a media URL to an absolute https URL for providers that fetch
   * media server-side (z.ai video_url). Relative /uploads paths resolve
   * against PUBLIC_APP_URL; null when impossible (relative + no PUBLIC_APP_URL).
   */
  private resolvePublicMediaUrl(url: string): string | null {
    if (/^https?:\/\//i.test(url)) return url;
    const base = (process.env.PUBLIC_APP_URL || '').trim().replace(/\/+$/, '');
    if (!base) return null;
    return `${base}${url.startsWith('/') ? '' : '/'}${url}`;
  }

  /**
   * Download a remote media URL (S3/Supabase public bucket, ngrok /uploads
   * tunnel, etc.) into a Buffer so the VLM can inline it. Returns the bytes +
   * MIME (from the response Content-Type, falling back to the URL extension)
   * or null on ANY failure — analyzeMedia skips the file, by design.
   */
  private async fetchRemoteMedia(
    url: string,
  ): Promise<{ buffer: Buffer; mime: string } | null> {
    const absolute = this.resolvePublicMediaUrl(url);
    if (!absolute) return null;
    try {
      const resp = await fetch(absolute, {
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
          `analyzeMedia: HTTP ${resp.status} downloading media ${url}`,
        );
        return null;
      }
      const mime =
        resp.headers.get('content-type')?.split(';')[0]?.trim() ||
        this.guessMime(url) ||
        '';
      if (!mime.startsWith('image/')) return null;
      // Stay well under the z.ai request-size limit for base64 inlining.
      const ab = await resp.arrayBuffer();
      if (ab.byteLength === 0 || ab.byteLength > 15 * 1024 * 1024) {
        this.logger.warn(
          `analyzeMedia: media ${url} skipped (${ab.byteLength} bytes)`,
        );
        return null;
      }
      return { buffer: Buffer.from(ab), mime };
    } catch (e) {
      this.logger.warn(
        `analyzeMedia: download failed for ${url}: ${
          e instanceof Error ? e.message : String(e)
        }`,
      );
      return null;
    }
  }

  // =========================================================================
  // Stage 2 — LLM: write unique copy per platform (Gemini → GLM fallback)
  // =========================================================================

  /**
   * The full VLM→LLM pipeline. Returns one { title, body, tags } per platform.
   *
   * Strategy: a SINGLE writer call with a JSON response asking for ALL
   * platforms at once (cheaper + faster than N parallel calls, and the model
   * can contrast the platforms against each other for tone). The platform
   * guidance is baked into the prompt per platform id.
   *
   * Writer chain: Gemini first; on ANY Gemini failure (missing key, network,
   * quota, geo-block, malformed JSON) the SAME prompt goes to GLM-4.7-Flash
   * (free) with the same 2-key Z.ai failover. Only if both writers fail does
   * this method throw.
   */
  async generatePerPlatformContent(
    input: GenerateAiContentInput,
  ): Promise<AiContentMap> {
    if (!input.platforms.length) {
      throw new ServiceError('VALIDATION_ERROR', 'No platforms selected');
    }

    // Stage 1 — VLM (Z.ai GLM-4.6V-Flash, both keys, graceful degrade).
    const mediaDescription = await this.analyzeMedia(input.mediaUrls);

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
      `Summary: ${input.summary}\n` +
      `Description: ${cleanDescription}\n\n` +
      (mediaDescription
        ? `MEDIA ANALYSIS (what the attached image/video shows)\n${mediaDescription}\n\n`
        : '') +
      `PLATFORMS + GUIDANCE\n${platformGuidance}\n\n` +
      `Return a JSON object with EXACTLY these keys (one per platform id ` +
      `listed above) and no other keys. Each value is { "title": string, ` +
      `"body": string, "tags": string[] }. "title" is a platform-specific ` +
      `headline (≤100 chars) — write "" (empty string) for platforms that ` +
      `have no separate title field. Tags are bare tokens WITHOUT the '#'. ` +
      `Respect each platform's character limit in the body. Example shape:\n` +
      `{"TWITTER":{"title":"","body":"...","tags":["webdev","buildinpublic"]},` +
      `"YOUTUBE":{"title":"...","body":"...","tags":["tech","tutorial"]}}\n\n` +
      `Return ONLY the JSON object, no markdown fences, no commentary.`;

    // Stage 2 — writer chain: Gemini → GLM-4.7-Flash.
    let raw: string | null = null;
    let writer = 'gemini';

    try {
      raw = await this.callGemini(
        [{ text: prompt }],
        { temperature: 0.85, maxOutputTokens: 4096, json: true },
      );
    } catch (geminiErr) {
      const geminiMsg =
        geminiErr instanceof Error ? geminiErr.message : String(geminiErr);
      this.logger.warn(
        `Gemini writer failed (${geminiMsg}); falling back to GLM ${resolveZaiTextModel()}`,
      );
      if (!this.hasZaiKeys) {
        // No Z.ai keys → the GLM fallback is unavailable; surface Gemini's
        // error (the actionable one for the operator).
        throw geminiErr;
      }
      try {
        writer = 'glm';
        raw = await this.callZai(this.buildZaiWriterRequest(prompt));
      } catch (glmErr) {
        const glmMsg = glmErr instanceof Error ? glmErr.message : String(glmErr);
        throw new ServiceError(
          'INTERNAL',
          `All AI writers failed. Gemini: ${geminiMsg} | GLM ${resolveZaiTextModel()}: ${glmMsg}`,
        );
      }
    }

    if (raw === null) {
      // Defensive: callGemini/callZai either return text or throw.
      throw new ServiceError('INTERNAL', 'AI writer returned no content.');
    }
    return this.parseContentMap(raw, input.platforms, writer);
  }

  /**
   * The GLM writer request. Same assistant-prelude structure as the skill's
   * scripts so behavior matches the VLM stage ("Output only text, no
   * markdown." — the JSON-only instruction lives in the user prompt).
   */
  private buildZaiWriterRequest(prompt: string): ZaiChatRequest {
    return {
      model: resolveZaiTextModel(),
      messages: [
        {
          role: 'assistant',
          content: 'Output only text, no markdown.',
        },
        {
          role: 'user',
          content: prompt,
        },
      ],
      thinking: { type: 'disabled' },
      temperature: 0.85,
      max_tokens: 4096,
    };
  }

  /** Best-practice tone/length guidance per platform, for the prompt. */
  private platformGuidance(platform: Platform): string {
    switch (platform) {
      case 'TWITTER':
      case 'TWITTER_COOKIE':
        return 'X/Twitter: punchy, ≤280 chars, 1-2 hashtags, conversational, hook in the first line, no separate title (title="")';
      case 'LINKEDIN':
        return 'LinkedIn: professional, narrative, ≤3000 chars, max 3 hashtags, thought-leadership tone, no separate title (title="")';
      case 'DISCORD':
        return 'Discord: casual, community-friendly, ≤2000 chars, can use emoji, max 2 hashtags, no separate title (title="")';
      case 'DEVTO':
        return 'Dev.to: developer-focused, markdown allowed, intro hook + value, max 4 tags, SEO-friendly title ≤100 chars';
      case 'TELEGRAM':
        return 'Telegram: concise broadcast style, ≤1000 chars, 2-3 hashtags, clean formatting, no separate title (title="")';
      case 'BLUESKY':
        return 'Bluesky: ≤300 chars, friendly/indie tone, 1-2 hashtags, link-friendly, no separate title (title="")';
      case 'FACEBOOK':
        return 'Facebook: warm, story-driven, ≤500 chars works best, 2-3 hashtags, no separate title (title="")';
      case 'INSTAGRAM':
        return 'Instagram: visual-first caption, ≤2200 chars, 5-10 hashtags at the end, emoji-friendly, no separate title (title="")';
      case 'YOUTUBE':
        return 'YouTube: title ≤100 chars (SEO-friendly), description ≤5000 chars with SEO first 2 lines, 3-5 tags';
      case 'THREADS':
        return 'Threads: conversational, ≤500 chars, 0-2 hashtags, intimate tone, no separate title (title="")';
      default:
        return 'Write an engaging post tailored to this platform';
    }
  }

  /** Parse + validate the writer's JSON output into a typed map. */
  private parseContentMap(
    raw: string,
    platforms: Platform[],
    writer: string,
  ): AiContentMap {
    let parsed: unknown;
    try {
      parsed = JSON.parse(this.extractJson(raw));
    } catch {
      throw new ServiceError(
        'INTERNAL',
        `${writer === 'gemini' ? 'Gemini' : 'GLM'} returned malformed JSON. Try again.`,
      );
    }

    if (typeof parsed !== 'object' || parsed === null) {
      throw new ServiceError(
        'INTERNAL',
        `${writer === 'gemini' ? 'Gemini' : 'GLM'} returned a non-object response`,
      );
    }

    const result: AiContentMap = {};
    const obj = parsed as Record<string, unknown>;
    for (const p of platforms) {
      const entry = obj[p];
      if (!entry || typeof entry !== 'object') continue;
      const e = entry as Record<string, unknown>;
      const body = typeof e.body === 'string' ? e.body.trim() : '';
      // Title is optional in the model output: missing/absent = "" (the
      // shared PostCard title is used downstream).
      const title = typeof e.title === 'string' ? e.title.trim().slice(0, 100) : '';
      const tags = Array.isArray(e.tags)
        ? e.tags.map((t) => String(t).trim().replace(/^#/, '')).filter(Boolean)
        : [];
      if (body) {
        result[p] = { title, body, tags };
      }
    }

    if (Object.keys(result).length === 0) {
      throw new ServiceError(
        'INTERNAL',
        `${writer === 'gemini' ? 'Gemini' : 'GLM'} did not return any usable platform content`,
      );
    }
    return result;
  }

  /** Strip a ```json fence if the model ignored the JSON instruction. */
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

  // =========================================================================
  // Gemini REST client (native fetch) — the primary writer
  // =========================================================================

  /**
   * Core Gemini call with automatic retry on transient failures
   * (429 rate-limit, 503 model-overloaded, network errors). Exponential
   * backoff: 1s, 2s, 4s, ... After the final attempt the error propagates to
   * generatePerPlatformContent, which fails over to GLM-4.7-Flash.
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
        // prompt blocked, empty response) surface immediately — the GLM
        // fallback handles them.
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
   * response. Throws ServiceError on any failure so callGemini can decide
   * retry vs. propagate (→ GLM fallback).
   */
  private async callGeminiOnce(
    parts: GeminiPart[],
    opts: { temperature?: number; maxOutputTokens?: number; json?: boolean } = {},
  ): Promise<string> {
    const url = `${GEMINI_BASE}/${resolveGeminiModel()}:generateContent?key=${encodeURIComponent(this.geminiApiKey)}`;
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
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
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
            `(Google AI Studio geo-restriction). Original error: ${msg}`,
        );
      }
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
}
