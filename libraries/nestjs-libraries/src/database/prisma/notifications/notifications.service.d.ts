import { NotificationsRepository, type NotificationType } from './notifications.repository';
import { UserRepository } from '../users/users.repository';
import { EmailService } from '../../../services/email.service';
export declare class NotificationsService {
    private readonly _notifications;
    private readonly _users;
    private readonly _email;
    private readonly logger;
    constructor(_notifications: NotificationsRepository, _users: UserRepository, _email: EmailService);
    getUnreadCount(userId: string): Promise<{
        total: number;
    }>;
    getNotifications(userId: string, take?: number): Promise<{
        notifications: {
            id: string;
            type: string;
            content: string;
            link: string;
            createdAt: string;
        }[];
    }>;
    inAppNotification(userId: string, subject: string, message: string, sendEmail?: boolean, type?: NotificationType): Promise<void>;
}
