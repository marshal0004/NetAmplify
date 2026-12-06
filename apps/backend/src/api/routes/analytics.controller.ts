// /home/z/my-project/netamplify-app/apps/backend/src/api/routes/analytics.controller.ts
// NetAmplify — AnalyticsController (M9, postflare worker/routes/analytics.ts
// port: summary + per-post metrics + on-demand refresh).
//
//   GET  /api/analytics/summary?from&to   → totals + byPlatform (engagements
//                                           summed from stored PostTarget metrics)
//   GET  /api/posts/:id/metrics           → stored per-target metrics
//   POST /api/analytics/refresh { postId } → fetch fresh metrics from the
//                                           platform (60s cooldown per target)
//
// Metrics fetchers exist only where NetAmplify's stored credentials can
// query the platform (Dev.to, Bluesky) — other platforms answer
// `not_supported` honestly (never fake numbers).

import { Body, Controller, Get, HttpCode, Param, Post, Query, Req, UseGuards, Inject } from '@nestjs/common';
import type { Request } from 'express';
import {
  AnalyticsService,
  ANALYTICS_CAPABILITIES,
} from '@netamplify/nestjs-libraries/platforms/analytics/analytics.service';
import { JwtAuthGuard } from '../../services/auth/guards/jwt-auth.guard';
import { errorMapper, ServiceError } from '@netamplify/nestjs-libraries/services/error.mapper';

function getUserId(req: Request): string {
  const user = req.user as { id?: string } | undefined;
  if (!user?.id) {
    throw new ServiceError('UNAUTHENTICATED', 'Authentication required');
  }
  return user.id;
}

/** Parse an ISO date param; 400 with a clear message when invalid. */
function parseDateParam(value: string | undefined, fallback: Date, field: string): Date {
  if (!value) return fallback;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new ServiceError('VALIDATION_ERROR', `${field} must be an ISO date string, got "${value}"`);
  }
  return parsed;
}

@Controller()
@UseGuards(JwtAuthGuard)
export class AnalyticsController {
  constructor(
    @Inject(AnalyticsService) private readonly _analytics: AnalyticsService,
  ) {}

  /**
   * GET /api/analytics/summary?from=ISO&to=ISO
   * Defaults: last 30 days (postflare range() default); max span 366 days.
   */
  @Get('api/analytics/summary')
  @HttpCode(200)
  async summary(
    @Query('from') from: string | undefined,
    @Query('to') to: string | undefined,
    @Req() req: Request,
  ) {
    try {
      const toDefault = new Date();
      const fromDate = parseDateParam(from, new Date(toDefault.getTime() - 30 * 24 * 3600 * 1000), 'from');
      const toDate = parseDateParam(to, toDefault, 'to');
      if (fromDate >= toDate) {
        throw new ServiceError('VALIDATION_ERROR', 'from must be before to');
      }
      if (toDate.getTime() - fromDate.getTime() > 366 * 24 * 3600 * 1000) {
        throw new ServiceError('VALIDATION_ERROR', 'Range exceeds the 366-day maximum');
      }
      return await this._analytics.getSummary(getUserId(req), { from: fromDate, to: toDate });
    } catch (e) {
      throw errorMapper(e);
    }
  }

  /** GET /api/posts/:id/metrics — stored metrics per target. */
  @Get('api/posts/:id/metrics')
  @HttpCode(200)
  async postMetrics(@Param() params: { id: string }, @Req() req: Request) {
    try {
      return await this._analytics.getPostMetrics(getUserId(req), params.id);
    } catch (e) {
      throw errorMapper(e);
    }
  }

  /**
   * POST /api/analytics/refresh { postId }
   * Fetches fresh metrics from the platforms (postflare refresh endpoint);
   * per-target skips are reported, never thrown wholesale.
   */
  @Post('api/analytics/refresh')
  @HttpCode(200)
  async refresh(@Body() body: unknown, @Req() req: Request) {
    try {
      const postId =
        typeof (body as { postId?: unknown })?.postId === 'string'
          ? ((body as { postId: string }).postId).trim()
          : '';
      if (!postId) {
        throw new ServiceError('VALIDATION_ERROR', 'postId is required');
      }
      return await this._analytics.refreshPostMetrics(getUserId(req), postId);
    } catch (e) {
      throw errorMapper(e);
    }
  }

  /** GET /api/analytics/capabilities — which platforms have fetchable metrics. */
  @Get('api/analytics/capabilities')
  @HttpCode(200)
  capabilities() {
    return { platforms: Object.values(ANALYTICS_CAPABILITIES) };
  }
}
