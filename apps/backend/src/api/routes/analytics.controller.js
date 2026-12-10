"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AnalyticsController = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const analytics_service_1 = require("../../../../../libraries/nestjs-libraries/src/platforms/analytics/analytics.service");
const jwt_auth_guard_1 = require("../../services/auth/guards/jwt-auth.guard");
const error_mapper_1 = require("../../../../../libraries/nestjs-libraries/src/services/error.mapper");
function getUserId(req) {
    const user = req.user;
    if (!(user === null || user === void 0 ? void 0 : user.id)) {
        throw new error_mapper_1.ServiceError('UNAUTHENTICATED', 'Authentication required');
    }
    return user.id;
}
function parseDateParam(value, fallback, field) {
    if (!value)
        return fallback;
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
        throw new error_mapper_1.ServiceError('VALIDATION_ERROR', `${field} must be an ISO date string, got "${value}"`);
    }
    return parsed;
}
let AnalyticsController = class AnalyticsController {
    constructor(_analytics) {
        this._analytics = _analytics;
    }
    async summary(from, to, req) {
        try {
            const toDefault = new Date();
            const fromDate = parseDateParam(from, new Date(toDefault.getTime() - 30 * 24 * 3600 * 1000), 'from');
            const toDate = parseDateParam(to, toDefault, 'to');
            if (fromDate >= toDate) {
                throw new error_mapper_1.ServiceError('VALIDATION_ERROR', 'from must be before to');
            }
            if (toDate.getTime() - fromDate.getTime() > 366 * 24 * 3600 * 1000) {
                throw new error_mapper_1.ServiceError('VALIDATION_ERROR', 'Range exceeds the 366-day maximum');
            }
            return await this._analytics.getSummary(getUserId(req), { from: fromDate, to: toDate });
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
    async postMetrics(params, req) {
        try {
            return await this._analytics.getPostMetrics(getUserId(req), params.id);
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
    async refresh(body, req) {
        try {
            const postId = typeof (body === null || body === void 0 ? void 0 : body.postId) === 'string'
                ? (body.postId).trim()
                : '';
            if (!postId) {
                throw new error_mapper_1.ServiceError('VALIDATION_ERROR', 'postId is required');
            }
            return await this._analytics.refreshPostMetrics(getUserId(req), postId);
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
    capabilities() {
        return { platforms: Object.values(analytics_service_1.ANALYTICS_CAPABILITIES) };
    }
};
exports.AnalyticsController = AnalyticsController;
tslib_1.__decorate([
    (0, common_1.Get)('api/analytics/summary'),
    (0, common_1.HttpCode)(200),
    tslib_1.__param(0, (0, common_1.Query)('from')),
    tslib_1.__param(1, (0, common_1.Query)('to')),
    tslib_1.__param(2, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [String, String, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], AnalyticsController.prototype, "summary", null);
tslib_1.__decorate([
    (0, common_1.Get)('api/posts/:id/metrics'),
    (0, common_1.HttpCode)(200),
    tslib_1.__param(0, (0, common_1.Param)()),
    tslib_1.__param(1, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [Object, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], AnalyticsController.prototype, "postMetrics", null);
tslib_1.__decorate([
    (0, common_1.Post)('api/analytics/refresh'),
    (0, common_1.HttpCode)(200),
    tslib_1.__param(0, (0, common_1.Body)()),
    tslib_1.__param(1, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [Object, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], AnalyticsController.prototype, "refresh", null);
tslib_1.__decorate([
    (0, common_1.Get)('api/analytics/capabilities'),
    (0, common_1.HttpCode)(200),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", []),
    tslib_1.__metadata("design:returntype", void 0)
], AnalyticsController.prototype, "capabilities", null);
exports.AnalyticsController = AnalyticsController = tslib_1.__decorate([
    (0, common_1.Controller)(),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    tslib_1.__param(0, (0, common_1.Inject)(analytics_service_1.AnalyticsService)),
    tslib_1.__metadata("design:paramtypes", [analytics_service_1.AnalyticsService])
], AnalyticsController);
//# sourceMappingURL=analytics.controller.js.map