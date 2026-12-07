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
// Reuses PostCardService / AiService / ConnectionsService / PublishService
// unchanged — the guard sets req.user to the key's owner, so every query
// stays ownership-scoped (postiz PublicAuthMiddleware setOrg equivalent,
// single-user form). The AI handler mirrors PostCardController.generateAiContent
// line-for-line so dashboard and PWA produce identical copy.

import { Body, Controller, Get, HttpCode, Param, Post, Query, Req, UseGuards, Inject } from '@nestjs/common';
import type { Request } from 'express';
import { PublishService, type PublishResultView } from '../publish/publish.service';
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
  ) {}

  /** GET /api/public/v1/posts — paginated posts of the key's owner. */
  @Get('posts')
  @HttpCode(200)
  async list(
    @Query('page') page: string = '1',
    @Query('pageSize') pageSize: string = '20',
    @Req() req: Request,
  ) {
    try {
      const p = Math.max(1, Number.parseInt(page, 10) || 1);
      const ps = Math.min(50, Math.max(1, Number.parseInt(pageSize, 10) || 20));
      return await this._publish.list(getUserId(req), p, ps);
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
