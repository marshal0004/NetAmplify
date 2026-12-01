// /home/z/my-project/netamplify-app/apps/backend/src/services/tags/tags.controller.ts
// NetAmplify — TagsController (M6 tags panel, additive).
//
// Per apps/web/CONVENTIONS.md (additive API contract):
//   GET    /api/tags                          → Tag[] (postCardIds included)
//   POST   /api/tags { name, color }          → 201 Tag
//   PATCH  /api/tags/:id { name?, color? }    → 200 Tag
//   DELETE /api/tags/:id                      → 204 (PostCardTag rows cascade)
//   POST   /api/postcards/:id/tags { tagId }  → 201 { ok: true }
//   DELETE /api/postcards/:id/tags/:tagId     → 204
//
// All routes are JwtAuthGuard-protected and userId-scoped (the :id params
// only locate rows — ownership is enforced in TagsService).

import {
  Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Req, UseGuards, Inject } from '@nestjs/common';
import type { Request } from 'express';
import { TagsService, type TagView } from './tags.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { errorMapper, ServiceError } from '@netamplify/nestjs-libraries/services/error.mapper';

function getUserId(req: Request): string {
  const user = req.user as { id?: string } | undefined;
  if (!user?.id) {
    throw new ServiceError('UNAUTHENTICATED', 'Authentication required');
  }
  return user.id;
}

// Full route paths (like PublishController) because this controller owns
// two prefixes: /api/tags and /api/postcards/:id/tags.
@Controller()
@UseGuards(JwtAuthGuard)
export class TagsController {
  constructor(@Inject(TagsService) private readonly _tags: TagsService) {}

  /** GET /api/tags — the user's tags with postCardIds. */
  @Get('api/tags')
  @HttpCode(200)
  async list(@Req() req: Request): Promise<TagView[]> {
    try {
      return await this._tags.list(getUserId(req));
    } catch (e) {
      throw errorMapper(e);
    }
  }

  /**
   * POST /api/tags { name, color }
   * 201 TagView | 400 (validation) | 409 (name already used)
   */
  @Post('api/tags')
  @HttpCode(201)
  async create(@Body() body: unknown, @Req() req: Request): Promise<TagView> {
    try {
      return await this._tags.create(getUserId(req), body);
    } catch (e) {
      throw errorMapper(e);
    }
  }

  /**
   * PATCH /api/tags/:id { name?, color? }
   * 200 TagView | 400 (validation) | 404 (not owner/missing) | 409 (name dupe)
   */
  @Patch('api/tags/:id')
  @HttpCode(200)
  async update(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: Request,
  ): Promise<TagView> {
    try {
      return await this._tags.update(getUserId(req), id, body);
    } catch (e) {
      throw errorMapper(e);
    }
  }

  /** DELETE /api/tags/:id → 204 | 404. PostCardTag rows cascade. */
  @Delete('api/tags/:id')
  @HttpCode(204)
  async delete(@Param('id') id: string, @Req() req: Request): Promise<void> {
    try {
      await this._tags.delete(getUserId(req), id);
    } catch (e) {
      throw errorMapper(e);
    }
  }

  /**
   * POST /api/postcards/:id/tags { tagId }
   * 201 { ok: true } | 400 (validation) | 404 (card/tag not owned).
   * Idempotent — re-attaching an attached tag is a no-op success.
   */
  @Post('api/postcards/:id/tags')
  @HttpCode(201)
  async attach(
    @Param('id') postCardId: string,
    @Body() body: unknown,
    @Req() req: Request,
  ): Promise<{ ok: true }> {
    try {
      return await this._tags.attach(getUserId(req), postCardId, body);
    } catch (e) {
      throw errorMapper(e);
    }
  }

  /**
   * DELETE /api/postcards/:id/tags/:tagId
   * 204 | 404 (card/tag not owned, or tag not attached).
   */
  @Delete('api/postcards/:id/tags/:tagId')
  @HttpCode(204)
  async detach(
    @Param('id') postCardId: string,
    @Param('tagId') tagId: string,
    @Req() req: Request,
  ): Promise<void> {
    try {
      await this._tags.detach(getUserId(req), postCardId, tagId);
    } catch (e) {
      throw errorMapper(e);
    }
  }
}
