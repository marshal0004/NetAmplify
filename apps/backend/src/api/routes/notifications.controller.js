"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.NotificationsController = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const notifications_service_1 = require("../../../../../libraries/nestjs-libraries/src/database/prisma/notifications/notifications.service");
const jwt_auth_guard_1 = require("../../services/auth/guards/jwt-auth.guard");
const error_mapper_1 = require("../../../../../libraries/nestjs-libraries/src/services/error.mapper");
function getUserId(req) {
    const user = req.user;
    if (!(user === null || user === void 0 ? void 0 : user.id)) {
        throw new error_mapper_1.ServiceError('UNAUTHENTICATED', 'Authentication required');
    }
    return user.id;
}
let NotificationsController = class NotificationsController {
    constructor(_notifications) {
        this._notifications = _notifications;
    }
    async unreadCount(req) {
        try {
            return await this._notifications.getUnreadCount(getUserId(req));
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
    async list(take, req) {
        try {
            const parsed = take ? Number.parseInt(take, 10) : 10;
            const safeTake = Number.isFinite(parsed) ? parsed : 10;
            return await this._notifications.getNotifications(getUserId(req), safeTake);
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
};
exports.NotificationsController = NotificationsController;
tslib_1.__decorate([
    (0, common_1.Get)('api/notifications'),
    (0, common_1.HttpCode)(200),
    tslib_1.__param(0, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [Object]),
    tslib_1.__metadata("design:returntype", Promise)
], NotificationsController.prototype, "unreadCount", null);
tslib_1.__decorate([
    (0, common_1.Get)('api/notifications/list'),
    (0, common_1.HttpCode)(200),
    tslib_1.__param(0, (0, common_1.Query)('take')),
    tslib_1.__param(1, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [String, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], NotificationsController.prototype, "list", null);
exports.NotificationsController = NotificationsController = tslib_1.__decorate([
    (0, common_1.Controller)(),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    tslib_1.__param(0, (0, common_1.Inject)(notifications_service_1.NotificationsService)),
    tslib_1.__metadata("design:paramtypes", [notifications_service_1.NotificationsService])
], NotificationsController);
//# sourceMappingURL=notifications.controller.js.map