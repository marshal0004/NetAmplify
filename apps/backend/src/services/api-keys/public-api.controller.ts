// /home/z/my-project/netamplify-app/apps/backend/src/services/api-keys/public-api.controller.ts
// NetAmplify — PublicApiController (M9, postiz public-api pattern: a separate
// route tree authenticated by API key, never JWT).
//
//   GET  /api/public/v1/posts?page&pageSize     → the key owner's posts
//   GET  /api/public/v1/posts/:id               → one post + targets
//   POST /api/public/v1/postcards/:id/publish   → fan-out publish (same
//         PUBLISH_SCHEMA the dashboard uses, incl. scheduledAt + requestId
//         idempotency)
//
// Reuses PublishService unchanged — the guard sets req.user to the key's
// owner, so every query stays ownership-scoped (postiz PublicAuthMiddleware
// setOrg equivalent, single-user form).

import { Body, Controller, Get, HttpCode, Param, Post, Query, Req, UseGuards, Inject } from '@nestjs/common';
import type { Request } from 'express';
import { PublishService, type PublishResultView } from '../publish/publish.service';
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
  constructor(@Inject(PublishService) private readonly _publish: PublishService) {}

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
