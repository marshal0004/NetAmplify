// /home/z/my-project/netamplify-app/apps/backend/src/services/postcards/postcards.controller.ts
// NetAmplify — PostCardController (CRUD + preview).
//
// Per docs/05-API-SPEC.md:
//   GET    /api/postcards?page=1&pageSize=12 → { items, total, page }
//   POST   /api/postcards { title, summary, description, techStack[], repoUrl?, liveUrl? } → 201
//   GET    /api/postcards/:id → 200 | 403 | 404
//   PATCH  /api/postcards/:id (partial fields) → 200 | 400 | 403 | 404
//   DELETE /api/postcards/:id → 204 | 403 | 404

import {
  Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, Req, UseGuards, Inject } from '@nestjs/common';
import type { Request } from 'express';
import { PostCardService, type PostCardView } from '@netamplify/nestjs-libraries/database/prisma/postcards/postcards.service';
import { AiService, type AiContentMap, type ScheduleSuggestion } from '@netamplify/nestjs-libraries/ai/ai.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { errorMapper, ServiceError } from '@netamplify/nestjs-libraries/services/error.mapper';
import {
  PLATFORM_SCHEMA,
  GENERATE_AI_CONTENT_SCHEMA,
  SUGGEST_SCHEDULE_SCHEMA,
} from '@netamplify/nestjs-libraries/validation/schemas';
import type { Platform } from '@prisma/client';

function getUserId(req: Request): string {
  const user = req.user as { id?: string } | undefined;
  if (!user?.id) {
    throw new ServiceError('UNAUTHENTICATED', 'Authentication required');
  }
  return user.id;
}

@Controller('api/postcards')
@UseGuards(JwtAuthGuard)
export class PostCardController {
  constructor(
    @Inject(PostCardService) private readonly _postcards: PostCardService,
    @Inject(AiService) private readonly _ai: AiService,
  ) {}

  @Get()
  @HttpCode(200)
  async list(
    @Query('page') page: string = '1',
    @Query('pageSize') pageSize: string = '12',
    @Req() req: Request,
  ) {
    try {
      const p = Math.max(1, parseInt(page, 10) || 1);
      const ps = Math.min(50, Math.max(1, parseInt(pageSize, 10) || 12));
      return await this._postcards.list(getUserId(req), p, ps);
    } catch (e) {
      throw errorMapper(e);
    }
  }

  @Get(':id')
  @HttpCode(200)
  async get(@Param('id') id: string, @Req() req: Request): Promise<PostCardView> {
    try {
      return await this._postcards.get(getUserId(req), id);
    } catch (e) {
      throw errorMapper(e);
    }
  }

  @Post()
  @HttpCode(201)
  async create(@Body() body: unknown, @Req() req: Request): Promise<PostCardView> {
    try {
      return await this._postcards.create(getUserId(req), body);
    } catch (e) {
      throw errorMapper(e);
    }
  }

  @Patch(':id')
  @HttpCode(200)
  async update(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: Request,
  ): Promise<PostCardView> {
    try {
      return await this._postcards.update(getUserId(req), id, body);
    } catch (e) {
      throw errorMapper(e);
    }
  }

  @Delete(':id')
  @HttpCode(204)
  async delete(@Param('id') id: string, @Req() req: Request): Promise<void> {
    try {
      await this._postcards.delete(getUserId(req), id);
    } catch (e) {
      throw errorMapper(e);
    }
  }

  /**
   * Returns the Format Engine's output for the specified platform.
   * Used by the Publish page's live per-platform preview panel.
   */
  @Get(':id/preview')
  @HttpCode(200)
  async preview(
    @Param('id') id: string,
    @Query('platform') platformParam: string,
    @Req() req: Request,
  ) {
    try {
      if (!platformParam) {
        throw new ServiceError('VALIDATION_ERROR', 'platform query param is required');
      }
      const platform = parsePlatformParam(platformParam);
      return await this._postcards.preview(getUserId(req), id, platform);
    } catch (e) {
      throw errorMapper(e);
    }
  }

  /**
   * POST /api/postcards/:id/generate-ai-content
   * Body: { platforms: [Platform, ...] }
   *
   * Dialog #1 → Option A. Runs the VLM (analyze image) → LLM (write unique
   * copy per platform) pipeline and returns { <Platform>: { body, tags } } —
   * one entry per requested platform. The client drops these into the
   * vertical-stack preview cards and ships them back to /publish as
   * per-platform `aiContent` overrides.
   */
  @Post(':id/generate-ai-content')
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
      // Load the PostCard (403 if not owner) so the AI service gets the real
      // title/description/media — the client doesn't have to re-send them.
      const card = await this._postcards.get(userId, id);
      if (!card) {
        throw new ServiceError('NOT_FOUND', `PostCard ${id} not found`);
      }
      const content = await this._ai.generatePerPlatformContent({
        title: card.title,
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
   * POST /api/postcards/:id/suggest-schedule
   * Body: { platforms: [Platform, ...], title? }
   *
   * Dialog #2 → "Use AI-suggested scheduling time". Asks Gemini for the best
   * single posting time across the selected platforms + returns an ISO
   * datetime + a human rationale the UI shows next to the picker.
   */
  @Post(':id/suggest-schedule')
  @HttpCode(200)
  async suggestSchedule(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: Request,
  ): Promise<ScheduleSuggestion> {
    try {
      const parsed = SUGGEST_SCHEDULE_SCHEMA.safeParse(body);
      if (!parsed.success) {
        const firstIssue = parsed.error.issues[0];
        throw new ServiceError(
          'VALIDATION_ERROR',
          firstIssue
            ? `Invalid suggest-schedule input: ${firstIssue.path.join('.') || 'input'} — ${firstIssue.message}`
            : 'Invalid suggest-schedule input',
        );
      }
      // Verify ownership so the endpoint can't be used to probe others' cards.
      const card = await this._postcards.get(getUserId(req), id);
      if (!card) {
        throw new ServiceError('NOT_FOUND', `PostCard ${id} not found`);
      }
      return await this._ai.suggestSchedule(
        parsed.data.platforms as Platform[],
        parsed.data.title || card.title,
      );
    } catch (e) {
      throw errorMapper(e);
    }
  }
}

function parsePlatformParam(raw: string): Platform {
  const parsed = PLATFORM_SCHEMA.safeParse(raw.toUpperCase());
  if (!parsed.success) {
    throw new ServiceError(
      'VALIDATION_ERROR',
      `Unknown platform: "${raw}". Must be one of: DISCORD, DEVTO, TELEGRAM, BLUESKY, TWITTER, LINKEDIN, MASTODON, WORDPRESS, TWITTER_COOKIE, FACEBOOK, INSTAGRAM, YOUTUBE, THREADS.`
    );
  }
  return parsed.data;
}
