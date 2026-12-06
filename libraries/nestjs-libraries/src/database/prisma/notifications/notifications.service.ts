// /home/z/my-project/netamplify-app/libraries/nestjs-libraries/src/database/prisma/notifications/notifications.service.ts
// NetAmplify — NotificationService.
//
// Ported from postiz notification.service.ts `inAppNotification` — the
// single choke point for publish success/failure notifications: one call
// creates the in-app row and (when the user's email prefs allow) sends the
// email via the existing NetAmplify EmailService.sendEmailSync (postiz
// sendEmailsToOrg, adapted to the single-user model with per-user
// sendSuccessEmails / sendFailureEmails prefs).
//
// NetAmplify has no Temporal — postiz's digest workflow is replaced with
// direct synchronous sending (same simplification the repo already made
// for password-reset emails; email failures must never break publishing).

import { Injectable, Inject, Logger } from '@nestjs/common';
import {
  NotificationsRepository,
  type NotificationType,
} from './notifications.repository';
import { UserRepository } from '../users/users.repository';
import { EmailService } from '../../../services/email.service';

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @Inject(NotificationsRepository)
    private readonly _notifications: NotificationsRepository,
    @Inject(UserRepository) private readonly _users: UserRepository,
    @Inject(EmailService) private readonly _email: EmailService,
  ) {}

  /** Unread badge count (postiz getMainPageCount). */
  async getUnreadCount(userId: string): Promise<{ total: number }> {
    return { total: await this._notifications.getUnreadCount(userId) };
  }

  /** Latest notifications + mark-read (postiz getNotifications). */
  async getNotifications(userId: string, take = 10) {
    const notifications = await this._notifications.listAndMarkRead(userId, take);
    return {
      notifications: notifications.map((n) => ({
        id: n.id,
        type: n.type,
        content: n.content,
        link: n.link,
        createdAt: n.createdAt.toISOString(),
      })),
    };
  }

  /**
   * One call = one in-app notification (+ optional email).
   * postiz `inAppNotification(orgId, subject, message, sendEmail, digest, type)`.
   *
   * @param userId        notification recipient
   * @param subject       email subject (ignored when sendEmail=false)
   * @param message       in-app content AND email body
   * @param sendEmail     whether an email should be attempted at all
   * @param type          success | fail | info — gates on the user's prefs
   */
  async inAppNotification(
    userId: string,
    subject: string,
    message: string,
    sendEmail = false,
    type: NotificationType = 'success',
  ): Promise<void> {
    await this._notifications.createNotification(userId, type, message);

    if (!sendEmail) return;

    // postiz sendEmailsToOrg: filter by the user's email prefs per type.
    // 'info' notifications are always emailed (postiz: `if (type !== 'info')`
    // gate — reconnect hints must reach the user even with success mails off).
    const user = await this._users.findById(userId);
    if (!user) return;
    if (type === 'success' && !user.sendSuccessEmails) return;
    if (type === 'fail' && !user.sendFailureEmails) return;

    try {
      await this._email.sendEmailSync(user.email, subject, `<p>${message}</p>`);
    } catch (err) {
      // Email must never break publishing (postiz logs and continues too).
      this.logger.warn(
        `Notification email to ${user.email} failed: ${err instanceof Error ? err.message : err}`,
      );
    }
  }
}
