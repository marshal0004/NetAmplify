"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ConnectionsController = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const connections_service_1 = require("../../../../../libraries/nestjs-libraries/src/database/prisma/connections/connections.service");
const jwt_auth_guard_1 = require("../auth/guards/jwt-auth.guard");
const twitter_capture_service_1 = require("./twitter-capture.service");
const error_mapper_1 = require("../../../../../libraries/nestjs-libraries/src/services/error.mapper");
const schemas_1 = require("../../../../../libraries/nestjs-libraries/src/validation/schemas");
function getAuditContext(req) {
    var _a, _b;
    return {
        ip: ((_b = (_a = req.headers['x-forwarded-for']) === null || _a === void 0 ? void 0 : _a.split(',')[0]) === null || _b === void 0 ? void 0 : _b.trim()) || req.ip,
        userAgent: req.headers['user-agent'],
    };
}
function getUserId(req) {
    const user = req.user;
    if (!(user === null || user === void 0 ? void 0 : user.id)) {
        throw new error_mapper_1.ServiceError('UNAUTHENTICATED', 'Authentication required');
    }
    return user.id;
}
let ConnectionsController = class ConnectionsController {
    constructor(_conn, _twitterCapture) {
        this._conn = _conn;
        this._twitterCapture = _twitterCapture;
    }
    async list(req) {
        return this._conn.list(getUserId(req));
    }
    async connectDevto(body, req) {
        try {
            return await this._conn.saveSimpleConnection(getUserId(req), 'DEVTO', body, getAuditContext(req));
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
    async connectDiscord(body, req) {
        try {
            return await this._conn.saveSimpleConnection(getUserId(req), 'DISCORD', body, getAuditContext(req));
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
    async connectTelegram(body, req) {
        try {
            return await this._conn.saveSimpleConnection(getUserId(req), 'TELEGRAM', body, getAuditContext(req));
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
    async connectBluesky(body, req) {
        try {
            return await this._conn.saveSimpleConnection(getUserId(req), 'BLUESKY', body, getAuditContext(req));
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
    async connectTwitterCookie(body, req) {
        try {
            return await this._conn.saveSimpleConnectionSkipValidation(getUserId(req), 'TWITTER_COOKIE', body, getAuditContext(req));
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
    async captureTwitterLogin(req) {
        try {
            const capture = await this._twitterCapture.captureSession();
            const input = {
                authToken: capture.authToken,
                ct0: capture.ct0,
            };
            const result = await this._conn.saveSimpleConnectionSkipValidation(getUserId(req), 'TWITTER_COOKIE', input, getAuditContext(req));
            return {
                id: result.id,
                username: capture.username.startsWith('@') ? capture.username : `@${capture.username}`,
            };
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
    async disconnect(platformParam, req) {
        try {
            const platform = parsePlatformParam(platformParam);
            await this._conn.disconnect(getUserId(req), platform, getAuditContext(req));
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
    async autoCapture(platformParam, body, req) {
        try {
            const platform = parsePlatformParam(platformParam);
            if (platform !== 'TWITTER_COOKIE') {
                throw new error_mapper_1.ServiceError('VALIDATION_ERROR', `Auto-capture is only supported for TWITTER_COOKIE (got ${platform})`);
            }
            const rawBody = (body !== null && body !== void 0 ? body : {});
            const cookies = rawBody.cookies;
            if (!cookies || typeof cookies !== 'object' || Array.isArray(cookies)) {
                throw new error_mapper_1.ServiceError('VALIDATION_ERROR', 'Request body must contain a "cookies" object with cookie name → value pairs');
            }
            const cookieMap = cookies;
            const input = mapCookiesToInput(platform, cookieMap);
            return await this._conn.saveSimpleConnectionSkipValidation(getUserId(req), platform, input, getAuditContext(req));
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
    async getCookies(platformParam, req) {
        try {
            const platform = parsePlatformParam(platformParam);
            if (platform !== 'TWITTER_COOKIE') {
                throw new error_mapper_1.ServiceError('VALIDATION_ERROR', `Cookie retrieval is only supported for TWITTER_COOKIE`);
            }
            const creds = await this._conn.getDecryptedCredentials(getUserId(req), platform);
            if (!creds) {
                throw new error_mapper_1.ServiceError('NOT_FOUND', `No connection found for ${platform}`);
            }
            const cookies = {};
            const credMap = creds;
            if (platform === 'TWITTER_COOKIE') {
                if (credMap.authToken)
                    cookies.auth_token = String(credMap.authToken);
                if (credMap.ct0)
                    cookies.ct0 = String(credMap.ct0);
            }
            return { cookies };
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
};
exports.ConnectionsController = ConnectionsController;
tslib_1.__decorate([
    (0, common_1.Get)(),
    (0, common_1.HttpCode)(200),
    tslib_1.__param(0, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [Object]),
    tslib_1.__metadata("design:returntype", Promise)
], ConnectionsController.prototype, "list", null);
tslib_1.__decorate([
    (0, common_1.Post)('devto'),
    (0, common_1.HttpCode)(201),
    tslib_1.__param(0, (0, common_1.Body)()),
    tslib_1.__param(1, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [Object, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], ConnectionsController.prototype, "connectDevto", null);
tslib_1.__decorate([
    (0, common_1.Post)('discord'),
    (0, common_1.HttpCode)(201),
    tslib_1.__param(0, (0, common_1.Body)()),
    tslib_1.__param(1, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [Object, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], ConnectionsController.prototype, "connectDiscord", null);
tslib_1.__decorate([
    (0, common_1.Post)('telegram'),
    (0, common_1.HttpCode)(201),
    tslib_1.__param(0, (0, common_1.Body)()),
    tslib_1.__param(1, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [Object, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], ConnectionsController.prototype, "connectTelegram", null);
tslib_1.__decorate([
    (0, common_1.Post)('bluesky'),
    (0, common_1.HttpCode)(201),
    tslib_1.__param(0, (0, common_1.Body)()),
    tslib_1.__param(1, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [Object, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], ConnectionsController.prototype, "connectBluesky", null);
tslib_1.__decorate([
    (0, common_1.Post)('twitter-cookie'),
    (0, common_1.HttpCode)(201),
    tslib_1.__param(0, (0, common_1.Body)()),
    tslib_1.__param(1, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [Object, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], ConnectionsController.prototype, "connectTwitterCookie", null);
tslib_1.__decorate([
    (0, common_1.Post)('twitter-cookie/capture'),
    (0, common_1.HttpCode)(201),
    tslib_1.__param(0, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [Object]),
    tslib_1.__metadata("design:returntype", Promise)
], ConnectionsController.prototype, "captureTwitterLogin", null);
tslib_1.__decorate([
    (0, common_1.Delete)(':platform'),
    (0, common_1.HttpCode)(204),
    tslib_1.__param(0, (0, common_1.Param)('platform')),
    tslib_1.__param(1, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [String, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], ConnectionsController.prototype, "disconnect", null);
tslib_1.__decorate([
    (0, common_1.Post)(':platform/auto-capture'),
    (0, common_1.HttpCode)(201),
    tslib_1.__param(0, (0, common_1.Param)('platform')),
    tslib_1.__param(1, (0, common_1.Body)()),
    tslib_1.__param(2, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [String, Object, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], ConnectionsController.prototype, "autoCapture", null);
tslib_1.__decorate([
    (0, common_1.Get)(':platform/cookies'),
    (0, common_1.HttpCode)(200),
    tslib_1.__param(0, (0, common_1.Param)('platform')),
    tslib_1.__param(1, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [String, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], ConnectionsController.prototype, "getCookies", null);
exports.ConnectionsController = ConnectionsController = tslib_1.__decorate([
    (0, common_1.Controller)('api/connections'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    tslib_1.__param(0, (0, common_1.Inject)(connections_service_1.ConnectionsService)),
    tslib_1.__param(1, (0, common_1.Inject)(twitter_capture_service_1.TwitterCaptureService)),
    tslib_1.__metadata("design:paramtypes", [connections_service_1.ConnectionsService,
        twitter_capture_service_1.TwitterCaptureService])
], ConnectionsController);
function mapCookiesToInput(platform, cookies) {
    switch (platform) {
        case 'TWITTER_COOKIE': {
            const input = {};
            if (cookies.auth_token)
                input.authToken = cookies.auth_token;
            if (cookies.ct0)
                input.ct0 = cookies.ct0;
            return input;
        }
        default:
            return {};
    }
}
function parsePlatformParam(raw) {
    const upper = raw.toUpperCase().replace(/-/g, '_');
    const parsed = schemas_1.PLATFORM_SCHEMA.safeParse(upper);
    if (!parsed.success) {
        throw new error_mapper_1.ServiceError('VALIDATION_ERROR', `Unknown platform: "${raw}". Must be one of: DISCORD, DEVTO, TELEGRAM, BLUESKY, TWITTER, LINKEDIN, MASTODON, WORDPRESS, TWITTER_COOKIE, FACEBOOK, INSTAGRAM.`);
    }
    return parsed.data;
}
//# sourceMappingURL=connections.controller.js.map