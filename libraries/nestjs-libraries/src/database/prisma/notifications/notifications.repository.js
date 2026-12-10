"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.NotificationsRepository = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const prisma_service_1 = require("../prisma.service");
let NotificationsRepository = class NotificationsRepository {
    constructor(_prisma) {
        this._prisma = _prisma;
    }
    async createNotification(userId, type, content, link) {
        return this._prisma.notification.create({
            data: Object.assign({ userId,
                type, content: content.slice(0, 500) }, (link ? { link } : {})),
        });
    }
    async getUnreadCount(userId) {
        return this._prisma.notification.count({
            where: { userId, readAt: null },
        });
    }
    async listAndMarkRead(userId, take = 10) {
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
};
exports.NotificationsRepository = NotificationsRepository;
exports.NotificationsRepository = NotificationsRepository = tslib_1.__decorate([
    (0, common_1.Injectable)(),
    tslib_1.__param(0, (0, common_1.Inject)(prisma_service_1.PrismaService)),
    tslib_1.__metadata("design:paramtypes", [prisma_service_1.PrismaService])
], NotificationsRepository);
//# sourceMappingURL=notifications.repository.js.map