// /home/z/my-project/netamplify-app/apps/backend/src/services/publish/publish.controller.ts
// NetAmplify — PublishController.
//
// Per docs/05-API-SPEC.md:
//   POST /api/postcards/:id/publish { platforms: [...], requestId? } → 201 { post: { id, targets: [{ id, platform, status }] } }
//   GET  /api/posts/:id → post + targets (for status polling)
//   POST /api/posts/:id/targets/:targetId/retry → 200 | 409
//
// Also exposes:
//   POST /api/publish/twitter-cookie-web — Playwright-based X publish
//   These bypass the Tauri WebView entirely — they spawn a real headless
//   Chromium on the backend, which uses real BoringSSL TLS (passes WAF).

import {
  Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, Req, UseGuards, Inject } from '@nestjs/common';
import type { Request } from 'express';
import { PublishService, type PublishResultView } from './publish.service';
import { PlaywrightPublishService } from './playwright-publish.service';
import { ConnectionsService } from '@netamplify/nestjs-libraries/database/prisma/connections/connections.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { errorMapper, ServiceError } from '@netamplify/nestjs-libraries/services/error.mapper';

function getUserId(req: Request): string {
  const user = req.user as { id?: string } | undefined;
  if (!user?.id) {
    throw new ServiceError('UNAUTHENTICATED', 'Authentication required');
  }
  return user.id;
}

function getAudit(req: Request) {
  return {
    ip: (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip,
    userAgent: req.headers['user-agent'],
  };
}

@Controller()
@UseGuards(JwtAuthGuard)
export class PublishController {
  constructor(
    @Inject(PublishService) private readonly _publish: PublishService,
    @Inject(PlaywrightPublishService) private readonly _playwright: PlaywrightPublishService,
    @Inject(ConnectionsService) private readonly _connections: ConnectionsService,
  ) {}

  /**
   * POST /api/postcards/:id/publish
   * Body: { platforms: [{ platform, options? }], requestId? }
   * Returns 201 { post: { id, targets: [{ id, platform, status }] } }
   * 400 if: no valid ACTIVE connection for a requested platform
   * 403 if: not postcard owner
   * 409 if: requestId already used (idempotency — returns existing Post)
   */
  @Post('api/postcards/:id/publish')
  @HttpCode(201)
  async publish(
    @Param('id') postCardId: string,
    @Body() body: unknown,
    @Req() req: Request,
  ): Promise<PublishResultView> {
    try {
      return await this._publish.publish(getUserId(req), postCardId, body, getAudit(req));
    } catch (e) {
      throw errorMapper(e);
    }
  }

  /**
   * GET /api/posts?page=1&platform=X&status=Y
   * Returns paginated list of user's posts with targets.
   */
  @Get('api/posts')
  @HttpCode(200)
  async list(
    @Query('page') page: string = '1',
    @Query('pageSize') pageSize: string = '20',
    @Query('platform') platform: string | undefined,
    @Query('status') status: string | undefined,
    @Req() req: Request,
  ) {
    try {
      const p = Math.max(1, parseInt(page, 10) || 1);
      const ps = Math.min(50, Math.max(1, parseInt(pageSize, 10) || 20));
      return await this._publish.list(getUserId(req), p, ps, {
        platform: platform as never,
        status,
      });
    } catch (e) {
      throw errorMapper(e);
    }
  }

  /**
   * GET /api/posts/:id
   * Returns single Post with all targets. UI polls this for status updates.
   */
  @Get('api/posts/:id')
  @HttpCode(200)
  async get(@Param('id') id: string, @Req() req: Request): Promise<PublishResultView> {
    try {
      return await this._publish.get(getUserId(req), id);
    } catch (e) {
      throw errorMapper(e);
    }
  }

  /**
   * PATCH /api/posts/:id (additive M3 — reschedule)
   * Body: { scheduledAt: <ISO date string> }
   * Re-delays every QUEUED target of the post to the new time and updates
   * Post.scheduledAt. Returns the updated post view (same shape as GET).
   * Errors: 400 (validation), 404 (not owner / missing), 409 (no QUEUED targets).
   */
  @Patch('api/posts/:id')
  @HttpCode(200)
  async reschedule(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: Request,
  ): Promise<PublishResultView> {
    try {
      return await this._publish.reschedule(getUserId(req), id, body);
    } catch (e) {
      throw errorMapper(e);
    }
  }

  /**
   * DELETE /api/posts/:id (additive M3 — cancel)
   * Deletes the Post + its PostTargets for the owning user.
   * Errors: 404 (not owner / missing). BullMQ jobs are left to no-op.
   */
  @Delete('api/posts/:id')
  @HttpCode(204)
  async cancel(@Param('id') id: string, @Req() req: Request): Promise<void> {
    try {
      await this._publish.cancel(getUserId(req), id);
    } catch (e) {
      throw errorMapper(e);
    }
  }

  /**
   * POST /api/posts/:id/targets/:targetId/retry
   * Returns 200 | 409 (not FAILED / attempts ≥3)
   */
  @Post('api/posts/:id/targets/:targetId/retry')
  @HttpCode(200)
  async retry(
    @Param('id') postId: string,
    @Param('targetId') targetId: string,
    @Req() req: Request,
  ): Promise<{ id: string; status: string }> {
    try {
      return await this._publish.retry(getUserId(req), postId, targetId, getAudit(req));
    } catch (e) {
      throw errorMapper(e);
    }
  }

  // ==========================================================================
  // Playwright-based publish endpoints (cookie platforms)
  // ==========================================================================
  //
  // These bypass the Tauri WebView entirely. The frontend calls these
  // Tauri commands. The backend spawns a headless Chromium, sets the
  // user's cookies, and calls the platform's API from inside the page
  // context — real Chrome TLS → bypasses X's WAF.

  /**
   * POST /api/publish/twitter-cookie-web
   * Body: { title, body, url?, hashtags? }
   *
   * Used by the "Test Publish" button on the Connect page for X (Twitter).
   * Fetches the user's stored X cookies from the encrypted vault,
   * then spawns headless Chromium to make the publish request.
   */
  @Post('api/publish/twitter-cookie-web')
  @HttpCode(200)
  async publishTwitterViaWeb(
    @Body() body: unknown,
    @Req() req: Request,
  ): Promise<{ id: string; url: string; success: boolean; error?: string }> {
    try {
      const userId = getUserId(req);

      // Step 1: Fetch decrypted X cookies
      const creds = await this._connections.getDecryptedCredentials(userId, 'TWITTER_COOKIE');
      if (!creds) {
        throw new ServiceError('NOT_FOUND', 'No X connection found. Please click Auto-Capture first.');
      }
      const credMap = creds as Record<string, unknown>;
      const cookies: Record<string, string> = {};
      if (credMap.authToken) cookies.auth_token = String(credMap.authToken);
      if (credMap.ct0) cookies.ct0 = String(credMap.ct0);

      // Step 2: Build the formatted post
      const b = (body || {}) as Record<string, unknown>;
      const formatted = {
        title: String(b.title ?? 'Test Post from NetAmplify'),
        body: String(b.body ?? ''),
        url: b.url ? String(b.url) : undefined,
        hashtags: Array.isArray(b.hashtags) ? b.hashtags.map(String) : undefined,
        options: b.options as Record<string, unknown> | undefined,
      };

      // Step 3: Spawn Playwright + publish
      return await this._playwright.publishToX({ cookies, formatted });
    } catch (e) {
      throw errorMapper(e);
    }
  }
}
