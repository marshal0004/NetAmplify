// /home/z/my-project/netamplify-app/apps/backend/src/services/api-keys/public-api.controller.ts
// NetAmplify — PublicApiController (M9, postiz public-api pattern: a separate
// route tree authenticated by API key, never JWT).
//
//   GET  /api/public/v1/posts?page&pageSize        → the key owner's posts
//   GET  /api/public/v1/posts/:id                  → one post + targets
//   POST /api/public/v1/postcards/:id/publish      → fan-out publish (same
//         PUBLISH_SCHEMA the dashboard uses, incl. scheduledAt + requestId
//         idempotency)
//
//   --- M10: chat/PWA surface (API-key equivalents of the JWT dashboard
//   postcard + AI flow, so a 1MB PWA / bot can create content, AI-generate
//   per-platform copy, list connected platforms, and publish — all with just
//   a na_ API key, no JWT login) ---
//   GET  /api/public/v1/connections                → connected platforms
//   GET  /api/public/v1/postcards?page&pageSize    → the key owner's postcards
//   POST /api/public/v1/postcards                  → create a PostCard
//   POST /api/public/v1/postcards/:id/generate-ai-content
//         → { content: { <Platform>: { title, body, tags } } }
//
//   --- M11: media + vision + scheduling controls (API-key equivalents so the
//   PWA can attach image/video posts, scan images with the VLM, cancel a
//   scheduled post, and filter history — the same things the JWT dashboard
//   upload/scan/cancel flow does) ---
//   POST /api/public/v1/uploads                → multipart upload (image or
//         video, same multer pipeline as POST /api/upload) → { url, ... }
//   POST /api/public/v1/ai/vision              → { imageUrl | mediaUrls } →
//         VLM description (Z.ai GLM-4.6V-Flash, NetAmplify's own keys)
//   DELETE /api/public/v1/posts/:id            → cancel a scheduled post
//   GET  /api/public/v1/posts?status=QUEUED    → status-filtered history
//
// Reuses PostCardService / AiService / ConnectionsService / PublishService
// unchanged — the guard sets req.user to the key's owner, so every query
// stays ownership-scoped (postiz PublicAuthMiddleware setOrg equivalent,
// single-user form). The AI handler mirrors PostCardController.generateAiContent
// line-for-line so dashboard and PWA produce identical copy.

import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { unlinkSync } from 'fs';
import {
  BadRequestException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { PublishService, type PublishResultView } from '../publish/publish.service';
import {
  MAX_FILE_SIZE,
  uploadStorage,
  uploadFileFilter,
  uploadLimits,
} from '../upload/upload.controller';
import {
  STORAGE_PROVIDER,
  type IStorageProvider,
} from '@netamplify/nestjs-libraries/upload/storage.interface';
import { PostCardService, type PostCardView } from '@netamplify/nestjs-libraries/database/prisma/postcards/postcards.service';
import { AiService, type AiContentMap } from '@netamplify/nestjs-libraries/ai/ai.service';
import { ConnectionsService, type ConnectionView } from '@netamplify/nestjs-libraries/database/prisma/connections/connections.service';
import { GENERATE_AI_CONTENT_SCHEMA } from '@netamplify/nestjs-libraries/validation/schemas';
import type { Platform } from '@prisma/client';
import { ApiKeyAuthGuard } from './api-key.guard';
import { errorMapper, ServiceError } from '@netamplify/nestjs-libraries/services/error.mapper';

function getUserId(req: Request): string {
  const user = req.user as { id?: string } | undefined;
  if (!user?.id) {
    throw new ServiceError('UNAUTHENTICATED', 'Authentication required');
  }
  return user.id;
}

@Controller('api/public/v1')
@UseGuards(ApiKeyAuthGuard)
export class PublicApiController {
  constructor(
    @Inject(PublishService) private readonly _publish: PublishService,
    @Inject(PostCardService) private readonly _postcards: PostCardService,
    @Inject(AiService) private readonly _ai: AiService,
    @Inject(ConnectionsService) private readonly _conn: ConnectionsService,
    @Inject(STORAGE_PROVIDER) private readonly _storage: IStorageProvider,
  ) {}

  /**
   * GET /api/public/v1/posts?page&pageSize&status — paginated posts of the
   * key's owner. `status` (QUEUED | PUBLISHING | SUCCESS | FAILED | SKIPPED)
   * filters like the dashboard's history tabs (e.g. status=SUCCESS → the
   * published archive, status=QUEUED → the scheduled queue).
   */
  @Get('posts')
  @HttpCode(200)
  async list(
    @Query('page') page: string = '1',
    @Query('pageSize') pageSize: string = '20',
    @Query('status') status: string = '',
    @Req() req: Request,
  ) {
    try {
      const p = Math.max(1, Number.parseInt(page, 10) || 1);
      const ps = Math.min(50, Math.max(1, Number.parseInt(pageSize, 10) || 20));
      const filters = status ? { status: status.toUpperCase() } : {};
      return await this._publish.list(getUserId(req), p, ps, filters);
    } catch (e) {
      throw errorMapper(e);
    }
  }

  /**
   * DELETE /api/public/v1/posts/:id — cancel a scheduled post (the PWA's
   * “/cancel” command). Same contract as the dashboard cancel: only QUEUED
   * targets are cancelled; everything else is rejected by PublishService.
   */
  @Delete('posts/:id')
  @HttpCode(200)
  async cancel(@Param('id') id: string, @Req() req: Request) {
    try {
      await this._publish.cancel(getUserId(req), id);
      return { ok: true, id, status: 'CANCELLED' };
    } catch (e) {
      throw errorMapper(e);
    }
  }

  /**
   * POST /api/public/v1/uploads — API-key media upload (image or video).
   *
   * Mirrors the JWT POST /api/upload line-for-line (same multer disk-storage
   * engine, extension filter, 50MB cap, storage provider) so the PWA can
   * attach media to posts exactly like the dashboard does. The guard already
   * set req.user from the na_ key, so multer's filename callback and the
   * user-scoped storage provider work unchanged. Response: { url, filename,
   * size, mimeType }.
   */
  @Post('uploads')
  @HttpCode(200)
  @UseInterceptors(
    FileInterceptor('file', {
      storage: uploadStorage,
      fileFilter: uploadFileFilter,
      limits: uploadLimits,
    }),
  )
  async upload(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Req() req: Request,
  ) {
    if (!file) {
      throw new BadRequestException(
        'No file found in upload. Use field name "file" (multipart/form-data).',
      );
    }
    if (file.size > MAX_FILE_SIZE) {
      try {
        unlinkSync(file.path);
      } catch {
        // best-effort cleanup — the validation error is the real signal
      }
      throw new PayloadTooLargeException(
        `File too large. Max size: ${MAX_FILE_SIZE / 1024 / 1024}MB`,
      );
    }
    try {
      const stored = await this._storage.uploadFile(file, getUserId(req));
      return {
        url: stored.url,
        filename: stored.filename,
        size: stored.size,
        mimeType: stored.mimeType,
      };
    } catch (e) {
      throw errorMapper(e);
    }
  }

  /**
   * POST /api/public/v1/ai/vision — scan an image with NetAmplify's VLM
   * (Z.ai GLM-4.6V-Flash, the same keys/stage the dashboard AI uses).
   *
   * Body: { "imageUrl": "https://…" } or { "mediaUrls": ["…", …] } —
   * typically the URL returned by POST /api/public/v1/uploads. Returns
   * { description } which the PWA shows and can feed into caption generation.
   */
  @Post('ai/vision')
  @HttpCode(200)
  async vision(@Body() body: unknown, @Req() req: Request) {
    try {
      void req;
      const b = (body || {}) as { imageUrl?: unknown; mediaUrls?: unknown };
      const urls: string[] = Array.isArray(b.mediaUrls)
        ? (b.mediaUrls as unknown[])
            .filter((u): u is string => typeof u === 'string' && u.length > 0)
        : [];
      if (typeof b.imageUrl === 'string' && b.imageUrl.length > 0) {
        urls.unshift(b.imageUrl);
      }
      if (!urls.length) {
        throw new ServiceError(
          'VALIDATION_ERROR',
          'No image provided — send { "imageUrl": "..." } (the URL returned by POST /api/public/v1/uploads)',
        );
      }
      return await this._ai.describeMedia(urls);
    } catch (e) {
      throw errorMapper(e);
    }
  }

  /** GET /api/public/v1/posts/:id — one post + targets (status polling). */
  @Get('posts/:id')
  @HttpCode(200)
  async get(@Param('id') id: string, @Req() req: Request): Promise<PublishResultView> {
    try {
      return await this._publish.get(getUserId(req), id);
    } catch (e) {
      throw errorMapper(e);
    }
  }

  /**
   * GET /api/public/v1/connections — the key owner's Connect Checklist.
   * Same shape as the JWT GET /api/connections, so the PWA can show only the
   * platforms the user has an ACTIVE connection for (and skip the rest).
   */
  @Get('connections')
  @HttpCode(200)
  async connections(@Req() req: Request): Promise<ConnectionView[]> {
    try {
      return await this._conn.list(getUserId(req));
    } catch (e) {
      throw errorMapper(e);
    }
  }

  /**
   * GET /api/public/v1/postcards?page&pageSize — the key owner's PostCards.
   * Same { items, total, page } shape as the dashboard list.
   */
  @Get('postcards')
  @HttpCode(200)
  async listPostCards(
    @Query('page') page: string = '1',
    @Query('pageSize') pageSize: string = '20',
    @Req() req: Request,
  ) {
    try {
      const p = Math.max(1, Number.parseInt(page, 10) || 1);
      const ps = Math.min(50, Math.max(1, Number.parseInt(pageSize, 10) || 20));
      return await this._postcards.list(getUserId(req), p, ps);
    } catch (e) {
      throw errorMapper(e);
    }
  }

  /**
   * POST /api/public/v1/postcards — create a PostCard.
   * Body: POSTCARD_CREATE_SCHEMA { title, summary, description, techStack?,
   * repoUrl?, liveUrl?, imageUrl?, mediaUrls? }. PostCardService.create parses
   * + validates internally (same path the dashboard uses).
   */
  @Post('postcards')
  @HttpCode(201)
  async createPostCard(@Body() body: unknown, @Req() req: Request): Promise<PostCardView> {
    try {
      return await this._postcards.create(getUserId(req), body);
    } catch (e) {
      throw errorMapper(e);
    }
  }

  /**
   * POST /api/public/v1/postcards/:id/generate-ai-content
   * Body: { platforms: [Platform, ...] }
   *
   * Mirrors PostCardController.generateAiContent exactly: loads the PostCard
   * (403 if not owner) so the AI service gets the real title/summary/
   * description/media, runs the VLM→LLM pipeline, and returns
   * { content: { <Platform>: { title, body, tags } } } — one entry per
   * requested platform. The PWA drops these into the publish body as
   * per-platform `aiContent` overrides.
   */
  @Post('postcards/:id/generate-ai-content')
  @HttpCode(200)
  async generateAiContent(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: Request,
  ): Promise<{ content: AiContentMap }> {
    try {
      const parsed = GENERATE_AI_CONTENT_SCHEMA.safeParse(body);
      if (!parsed.success) {
        const firstIssue = parsed.error.issues[0];
        throw new ServiceError(
          'VALIDATION_ERROR',
          firstIssue
            ? `Invalid generate-ai-content input: ${firstIssue.path.join('.') || 'input'} — ${firstIssue.message}`
            : 'Invalid generate-ai-content input',
        );
      }
      const userId = getUserId(req);
      const card = await this._postcards.get(userId, id);
      if (!card) {
        throw new ServiceError('NOT_FOUND', `PostCard ${id} not found`);
      }
      const content = await this._ai.generatePerPlatformContent({
        title: card.title,
        summary: card.summary,
        description: card.description,
        mediaUrls: [
          ...(card.imageUrl ? [card.imageUrl] : []),
          ...(card.mediaUrls || []),
        ],
        platforms: parsed.data.platforms as Platform[],
      });
      return { content };
    } catch (e) {
      throw errorMapper(e);
    }
  }

  /**
   * POST /api/public/v1/postcards/:id/publish — same publish contract as the
   * dashboard: { platforms: [...], requestId?, scheduledAt? }.
   */
  @Post('postcards/:id/publish')
  @HttpCode(201)
  async publish(
    @Param('id') postCardId: string,
    @Body() body: unknown,
    @Req() req: Request,
  ): Promise<PublishResultView> {
    try {
      return await this._publish.publish(getUserId(req), postCardId, body);
    } catch (e) {
      throw errorMapper(e);
    }
  }
}
