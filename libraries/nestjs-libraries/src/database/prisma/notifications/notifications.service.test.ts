// /home/z/my-project/netamplify-app/libraries/nestjs-libraries/src/database/prisma/notifications/notifications.service.test.ts
// Vitest unit tests for NotificationsService (postiz inAppNotification port):
// in-app row always created, email gated by the user's per-type prefs,
// 'info' always emailed, email failures never throw.

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NotificationsService } from './notifications.service';
import { NotificationsRepository } from './notifications.repository';
import { UserRepository } from '../users/users.repository';
import { EmailService } from '../../../services/email.service';

const buildDeps = () => {
  const rows: Array<{ userId: string; type: string; content: string; link?: string }> = [];
  const notifications = {
    createNotification: vi.fn(
      async (userId: string, type: string, content: string, link?: string) => {
        rows.push({ userId, type, content, link });
        return { id: `n-${rows.length}` };
      },
    ),
    getUnreadCount: vi.fn(async () => rows.length),
    listAndMarkRead: vi.fn(async () => rows.map((r, i) => ({
      id: `n-${i + 1}`,
      userId: r.userId,
      type: r.type,
      content: r.content,
      link: r.link ?? null,
      readAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    }))),
  } as unknown as NotificationsRepository;

  const users = {
    findById: vi.fn(),
  } as unknown as UserRepository;

  const email = {
    sendEmailSync: vi.fn(async () => undefined),
  } as unknown as EmailService;

  return { rows, notifications, users, email };
};

describe('NotificationsService.inAppNotification (postiz port)', () => {
  let deps: ReturnType<typeof buildDeps>;
  let service: NotificationsService;

  beforeEach(() => {
    deps = buildDeps();
    service = new NotificationsService(deps.notifications, deps.users, deps.email);
  });

  it('always creates the in-app row, even with sendEmail=false', async () => {
    await service.inAppNotification('u1', 'subj', 'published on X', false, 'success');
    expect(deps.rows).toHaveLength(1);
    expect(deps.rows[0]).toMatchObject({ userId: 'u1', type: 'success', content: 'published on X' });
    expect(deps.email.sendEmailSync).not.toHaveBeenCalled();
  });

  it('emails failures when sendFailureEmails=true (default)', async () => {
    (deps.users.findById as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 'u1',
      email: 'u1@example.com',
      sendSuccessEmails: false,
      sendFailureEmails: true,
    });
    await service.inAppNotification('u1', 'subj', 'post failed', true, 'fail');
    expect(deps.email.sendEmailSync).toHaveBeenCalledWith(
      'u1@example.com',
      'subj',
      '<p>post failed</p>',
    );
  });

  it('skips the success email when sendSuccessEmails=false', async () => {
    (deps.users.findById as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 'u1',
      email: 'u1@example.com',
      sendSuccessEmails: false,
      sendFailureEmails: true,
    });
    await service.inAppNotification('u1', 'subj', 'published', true, 'success');
    expect(deps.email.sendEmailSync).not.toHaveBeenCalled();
  });

  it("sends the success email when the user's pref allows it", async () => {
    (deps.users.findById as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 'u1',
      email: 'u1@example.com',
      sendSuccessEmails: true,
      sendFailureEmails: true,
    });
    await service.inAppNotification('u1', 'subj', 'published', true, 'success');
    expect(deps.email.sendEmailSync).toHaveBeenCalled();
  });

  it("emails 'info' even when the success pref is off (postiz type!=='info' gate)", async () => {
    (deps.users.findById as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 'u1',
      email: 'u1@example.com',
      sendSuccessEmails: false,
      sendFailureEmails: true,
    });
    await service.inAppNotification('u1', 'Reconnect X', 'connection revoked', true, 'info');
    expect(deps.email.sendEmailSync).toHaveBeenCalled();
  });

  it('an email provider failure never propagates (publishing must not break)', async () => {
    (deps.users.findById as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 'u1',
      email: 'u1@example.com',
      sendSuccessEmails: true,
      sendFailureEmails: true,
    });
    (deps.email.sendEmailSync as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error('resend 429'),
    );
    await expect(
      service.inAppNotification('u1', 'subj', 'published', true, 'success'),
    ).resolves.toBeUndefined();
    expect(deps.rows).toHaveLength(1); // in-app row still written
  });
});

describe('NotificationsService.getNotifications', () => {
  it('maps rows to the API shape with ISO timestamps', async () => {
    const deps = buildDeps();
    const service = new NotificationsService(deps.notifications, deps.users, deps.email);
    await service.inAppNotification('u1', 's', 'hello', false, 'fail');
    const result = await service.getNotifications('u1', 10);
    expect(result.notifications).toHaveLength(1);
    expect(result.notifications[0]).toMatchObject({
      type: 'fail',
      content: 'hello',
      link: null,
    });
    expect(new Date(result.notifications[0].createdAt).toString()).not.toBe('Invalid Date');
  });

  it('getUnreadCount returns the { total } badge shape', async () => {
    const deps = buildDeps();
    const service = new NotificationsService(deps.notifications, deps.users, deps.email);
    await service.inAppNotification('u1', 's', 'a', false, 'fail');
    await service.inAppNotification('u1', 's', 'b', false, 'success');
    expect(await service.getUnreadCount('u1')).toEqual({ total: 2 });
  });
});
