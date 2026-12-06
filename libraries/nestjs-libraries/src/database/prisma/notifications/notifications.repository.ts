// /home/z/my-project/netamplify-app/libraries/nestjs-libraries/src/database/prisma/notifications/notifications.repository.ts
// NetAmplify — Notification repository.
//
// Ported from postiz notifications.repository.ts (createNotification /
// getMainPageCount / getNotifications) — adapted per-user instead of
// per-organization (NetAmplify is single-user), and "unread" uses an
// explicit `readAt` column instead of postiz's `lastReadNotifications`
// on the user row (same semantics: fetching the list marks everything
// read).

import { Injectable, Inject } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import type { Notification } from '@prisma/client';

/** Postiz NotificationType — drives the bell row's icon/color. */
export type NotificationType = 'success' | 'fail' | 'info';

@Injectable()
export class NotificationsRepository {
  constructor(@Inject(PrismaService) private readonly _prisma: PrismaService) {}

  /** Insert one notification row (postiz createNotification). */
  async createNotification(
    userId: string,
    type: NotificationType,
    content: string,
    link?: string,
  ): Promise<Notification> {
    return this._prisma.notification.create({
      data: {
        userId,
        type,
        content: content.slice(0, 500),
        ...(link ? { link } : {}),
      },
    });
  }

  /** Unread count for the bell badge (postiz getMainPageCount). */
  async getUnreadCount(userId: string): Promise<number> {
    return this._prisma.notification.count({
      where: { userId, readAt: null },
    });
  }

  /**
   * Latest notifications, marking all as read in the same call
   * (postiz getNotifications — "fetching the list marks everything read").
   */
  async listAndMarkRead(userId: string, take = 10): Promise<Notification[]> {
    await this._prisma.notification.updateMany({
      where: { userId, readAt: null },
      data: { readAt: new Date() },
    });
    return this._prisma.notification.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: Math.min(Math.max(1, take), 50),
    });
  }
}
