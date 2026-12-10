"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PublishController = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const publish_service_1 = require("./publish.service");
const playwright_publish_service_1 = require("./playwright-publish.service");
const connections_service_1 = require("../../../../../libraries/nestjs-libraries/src/database/prisma/connections/connections.service");
const jwt_auth_guard_1 = require("../auth/guards/jwt-auth.guard");
const error_mapper_1 = require("../../../../../libraries/nestjs-libraries/src/services/error.mapper");
function getUserId(req) {
    const user = req.user;
    if (!(user === null || user === void 0 ? void 0 : user.id)) {
        throw new error_mapper_1.ServiceError('UNAUTHENTICATED', 'Authentication required');
    }
    return user.id;
}
function getAudit(req) {
    var _a, _b;
    return {
        ip: ((_b = (_a = req.headers['x-forwarded-for']) === null || _a === void 0 ? void 0 : _a.split(',')[0]) === null || _b === void 0 ? void 0 : _b.trim()) || req.ip,
        userAgent: req.headers['user-agent'],
    };
}
let PublishController = class PublishController {
    constructor(_publish, _playwright, _connections) {
        this._publish = _publish;
        this._playwright = _playwright;
        this._connections = _connections;
    }
    async publish(postCardId, body, req) {
        try {
            return await this._publish.publish(getUserId(req), postCardId, body, getAudit(req));
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
    async list(page = '1', pageSize = '20', platform, status, req) {
        try {
            const p = Math.max(1, parseInt(page, 10) || 1);
            const ps = Math.min(50, Math.max(1, parseInt(pageSize, 10) || 20));
            return await this._publish.list(getUserId(req), p, ps, {
                platform: platform,
                status,
            });
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
    async get(id, req) {
        try {
            return await this._publish.get(getUserId(req), id);
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
    async reschedule(id, body, req) {
        try {
            return await this._publish.reschedule(getUserId(req), id, body);
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
    async cancel(id, req) {
        try {
            await this._publish.cancel(getUserId(req), id);
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
    async retry(postId, targetId, req) {
        try {
            return await this._publish.retry(getUserId(req), postId, targetId, getAudit(req));
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
    async publishTwitterViaWeb(body, req) {
        var _a, _b;
        try {
            const userId = getUserId(req);
            const creds = await this._connections.getDecryptedCredentials(userId, 'TWITTER_COOKIE');
            if (!creds) {
                throw new error_mapper_1.ServiceError('NOT_FOUND', 'No X connection found. Please click Auto-Capture first.');
            }
            const credMap = creds;
            const cookies = {};
            if (credMap.authToken)
                cookies.auth_token = String(credMap.authToken);
            if (credMap.ct0)
                cookies.ct0 = String(credMap.ct0);
            const b = (body || {});
            const formatted = {
                title: String((_a = b.title) !== null && _a !== void 0 ? _a : 'Test Post from NetAmplify'),
                body: String((_b = b.body) !== null && _b !== void 0 ? _b : ''),
                url: b.url ? String(b.url) : undefined,
                hashtags: Array.isArray(b.hashtags) ? b.hashtags.map(String) : undefined,
                options: b.options,
            };
            return await this._playwright.publishToX({ cookies, formatted });
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
};
exports.PublishController = PublishController;
tslib_1.__decorate([
    (0, common_1.Post)('api/postcards/:id/publish'),
    (0, common_1.HttpCode)(201),
    tslib_1.__param(0, (0, common_1.Param)('id')),
    tslib_1.__param(1, (0, common_1.Body)()),
    tslib_1.__param(2, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [String, Object, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], PublishController.prototype, "publish", null);
tslib_1.__decorate([
    (0, common_1.Get)('api/posts'),
    (0, common_1.HttpCode)(200),
    tslib_1.__param(0, (0, common_1.Query)('page')),
    tslib_1.__param(1, (0, common_1.Query)('pageSize')),
    tslib_1.__param(2, (0, common_1.Query)('platform')),
    tslib_1.__param(3, (0, common_1.Query)('status')),
    tslib_1.__param(4, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [String, String, String, String, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], PublishController.prototype, "list", null);
tslib_1.__decorate([
    (0, common_1.Get)('api/posts/:id'),
    (0, common_1.HttpCode)(200),
    tslib_1.__param(0, (0, common_1.Param)('id')),
    tslib_1.__param(1, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [String, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], PublishController.prototype, "get", null);
tslib_1.__decorate([
    (0, common_1.Patch)('api/posts/:id'),
    (0, common_1.HttpCode)(200),
    tslib_1.__param(0, (0, common_1.Param)('id')),
    tslib_1.__param(1, (0, common_1.Body)()),
    tslib_1.__param(2, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [String, Object, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], PublishController.prototype, "reschedule", null);
tslib_1.__decorate([
    (0, common_1.Delete)('api/posts/:id'),
    (0, common_1.HttpCode)(204),
    tslib_1.__param(0, (0, common_1.Param)('id')),
    tslib_1.__param(1, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [String, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], PublishController.prototype, "cancel", null);
tslib_1.__decorate([
    (0, common_1.Post)('api/posts/:id/targets/:targetId/retry'),
    (0, common_1.HttpCode)(200),
    tslib_1.__param(0, (0, common_1.Param)('id')),
    tslib_1.__param(1, (0, common_1.Param)('targetId')),
    tslib_1.__param(2, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [String, String, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], PublishController.prototype, "retry", null);
tslib_1.__decorate([
    (0, common_1.Post)('api/publish/twitter-cookie-web'),
    (0, common_1.HttpCode)(200),
    tslib_1.__param(0, (0, common_1.Body)()),
    tslib_1.__param(1, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [Object, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], PublishController.prototype, "publishTwitterViaWeb", null);
exports.PublishController = PublishController = tslib_1.__decorate([
    (0, common_1.Controller)(),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    tslib_1.__param(0, (0, common_1.Inject)(publish_service_1.PublishService)),
    tslib_1.__param(1, (0, common_1.Inject)(playwright_publish_service_1.PlaywrightPublishService)),
    tslib_1.__param(2, (0, common_1.Inject)(connections_service_1.ConnectionsService)),
    tslib_1.__metadata("design:paramtypes", [publish_service_1.PublishService,
        playwright_publish_service_1.PlaywrightPublishService,
        connections_service_1.ConnectionsService])
], PublishController);
//# sourceMappingURL=publish.controller.js.map