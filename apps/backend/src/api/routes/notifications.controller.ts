// /home/z/my-project/netamplify-app/apps/backend/src/api/routes/notifications.controller.ts
// NetAmplify — NotificationsController (M9, postiz notifications.controller.ts
// port: GET / → unread badge count, GET /list → latest + mark-read).
//
//   GET /api/notifications        → { total } (bell badge)
//   GET /api/notifications/list   → { notifications: [...] } (marks all read)

import { Controller, Get, HttpCode, Query, Req, UseGuards, Inject } from '@nestjs/common';
import type { Request } from 'express';
import { NotificationsService } from '@netamplify/nestjs-libraries/database/prisma/notifications/notifications.service';
import { JwtAuthGuard } from '../../services/auth/guards/jwt-auth.guard';
import { errorMapper, ServiceError } from '@netamplify/nestjs-libraries/services/error.mapper';

function getUserId(req: Request): string {
  const user = req.user as { id?: string } | undefined;
  if (!user?.id) {
    throw new ServiceError('UNAUTHENTICATED', 'Authentication required');
  }
  return user.id;
}

@Controller()
@UseGuards(JwtAuthGuard)
export class NotificationsController {
  constructor(
    @Inject(NotificationsService) private readonly _notifications: NotificationsService,
  ) {}

  /** GET /api/notifications — unread count for the bell badge. */
  @Get('api/notifications')
  @HttpCode(200)
  async unreadCount(@Req() req: Request): Promise<{ total: number }> {
    try {
      return await this._notifications.getUnreadCount(getUserId(req));
    } catch (e) {
      throw errorMapper(e);
    }
  }

  /** GET /api/notifications/list — latest notifications; marks all read. */
  @Get('api/notifications/list')
  @HttpCode(200)
  async list(
    @Query('take') take: string | undefined,
    @Req() req: Request,
  ): Promise<ReturnType<NotificationsService['getNotifications']>> {
    try {
      const parsed = take ? Number.parseInt(take, 10) : 10;
      const safeTake = Number.isFinite(parsed) ? parsed : 10;
      return await this._notifications.getNotifications(getUserId(req), safeTake);
    } catch (e) {
      throw errorMapper(e);
    }
  }
}
