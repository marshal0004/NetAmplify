import type { Request } from 'express';
import { NotificationsService } from "../../../../../libraries/nestjs-libraries/src/database/prisma/notifications/notifications.service";
export declare class NotificationsController {
    private readonly _notifications;
    constructor(_notifications: NotificationsService);
    unreadCount(req: Request): Promise<{
        total: number;
    }>;
    list(take: string | undefined, req: Request): Promise<ReturnType<NotificationsService['getNotifications']>>;
}
