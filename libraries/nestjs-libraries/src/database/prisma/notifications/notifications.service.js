"use strict";
var NotificationsService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.NotificationsService = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const notifications_repository_1 = require("./notifications.repository");
const users_repository_1 = require("../users/users.repository");
const email_service_1 = require("../../../services/email.service");
let NotificationsService = NotificationsService_1 = class NotificationsService {
    constructor(_notifications, _users, _email) {
        this._notifications = _notifications;
        this._users = _users;
        this._email = _email;
        this.logger = new common_1.Logger(NotificationsService_1.name);
    }
    async getUnreadCount(userId) {
        return { total: await this._notifications.getUnreadCount(userId) };
    }
    async getNotifications(userId, take = 10) {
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
    async inAppNotification(userId, subject, message, sendEmail = false, type = 'success') {
        await this._notifications.createNotification(userId, type, message);
        if (!sendEmail)
            return;
        const user = await this._users.findById(userId);
        if (!user)
            return;
        if (type === 'success' && !user.sendSuccessEmails)
            return;
        if (type === 'fail' && !user.sendFailureEmails)
            return;
        try {
            await this._email.sendEmailSync(user.email, subject, `<p>${message}</p>`);
        }
        catch (err) {
            this.logger.warn(`Notification email to ${user.email} failed: ${err instanceof Error ? err.message : err}`);
        }
    }
};
exports.NotificationsService = NotificationsService;
exports.NotificationsService = NotificationsService = NotificationsService_1 = tslib_1.__decorate([
    (0, common_1.Injectable)(),
    tslib_1.__param(0, (0, common_1.Inject)(notifications_repository_1.NotificationsRepository)),
    tslib_1.__param(1, (0, common_1.Inject)(users_repository_1.UserRepository)),
    tslib_1.__param(2, (0, common_1.Inject)(email_service_1.EmailService)),
    tslib_1.__metadata("design:paramtypes", [notifications_repository_1.NotificationsRepository,
        users_repository_1.UserRepository,
        email_service_1.EmailService])
], NotificationsService);
//# sourceMappingURL=notifications.service.js.map