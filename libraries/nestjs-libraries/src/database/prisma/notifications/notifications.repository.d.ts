import { PrismaService } from '../prisma.service';
import type { Notification } from '@prisma/client';
export type NotificationType = 'success' | 'fail' | 'info';
export declare class NotificationsRepository {
    private readonly _prisma;
    constructor(_prisma: PrismaService);
    createNotification(userId: string, type: NotificationType, content: string, link?: string): Promise<Notification>;
    getUnreadCount(userId: string): Promise<number>;
    listAndMarkRead(userId: string, take?: number): Promise<Notification[]>;
}
