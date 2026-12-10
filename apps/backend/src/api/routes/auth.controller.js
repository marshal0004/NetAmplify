"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.UserController = exports.AccountController = exports.AuthController = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const auth_service_1 = require("../../services/auth/auth.service");
const jwt_auth_guard_1 = require("../../services/auth/guards/jwt-auth.guard");
const users_repository_1 = require("../../../../../libraries/nestjs-libraries/src/database/prisma/users/users.repository");
const schemas_1 = require("../../../../../libraries/nestjs-libraries/src/validation/schemas");
const error_mapper_1 = require("../../../../../libraries/nestjs-libraries/src/services/error.mapper");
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
let AuthController = class AuthController {
    constructor(_auth) {
        this._auth = _auth;
    }
    async signup(body, req) {
        try {
            return await this._auth.signup(body, getAuditContext(req));
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
    async login(body, req) {
        try {
            return await this._auth.login(body, getAuditContext(req));
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
    async logout() {
        return;
    }
    async me(req) {
        const userId = getUserId(req);
        const user = await this._auth.getCurrentUser(userId);
        if (!user) {
            throw (0, error_mapper_1.errorMapper)(new error_mapper_1.ServiceError('UNAUTHENTICATED', 'Authentication required'));
        }
        return user;
    }
    async resetRequest(body, req) {
        try {
            const token = await this._auth.requestPasswordReset(body, getAuditContext(req));
            if (token !== null) {
                if (process.env.EMAIL_PROVIDER === 'resend') {
                    console.log(`[DEV] Password reset link: ${process.env.PUBLIC_APP_URL || 'http://localhost:3000'}/reset?token=${token}`);
                }
                else {
                    console.log(`[DEV] Password reset link: ${process.env.PUBLIC_APP_URL || 'http://localhost:3000'}/reset?token=${token}`);
                }
            }
        }
        catch (e) {
            if (e instanceof error_mapper_1.ServiceError && e.code === 'VALIDATION_ERROR') {
                return;
            }
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
    async resetConfirm(body, req) {
        try {
            await this._auth.confirmPasswordReset(body, getAuditContext(req));
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
};
exports.AuthController = AuthController;
tslib_1.__decorate([
    (0, common_1.Post)('signup'),
    (0, common_1.HttpCode)(201),
    tslib_1.__param(0, (0, common_1.Body)()),
    tslib_1.__param(1, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [Object, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], AuthController.prototype, "signup", null);
tslib_1.__decorate([
    (0, common_1.Post)('login'),
    (0, common_1.HttpCode)(200),
    tslib_1.__param(0, (0, common_1.Body)()),
    tslib_1.__param(1, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [Object, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], AuthController.prototype, "login", null);
tslib_1.__decorate([
    (0, common_1.Post)('logout'),
    (0, common_1.HttpCode)(204),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", []),
    tslib_1.__metadata("design:returntype", Promise)
], AuthController.prototype, "logout", null);
tslib_1.__decorate([
    (0, common_1.Get)('me'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    (0, common_1.HttpCode)(200),
    tslib_1.__param(0, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [Object]),
    tslib_1.__metadata("design:returntype", Promise)
], AuthController.prototype, "me", null);
tslib_1.__decorate([
    (0, common_1.Post)('reset-request'),
    (0, common_1.HttpCode)(204),
    tslib_1.__param(0, (0, common_1.Body)()),
    tslib_1.__param(1, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [Object, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], AuthController.prototype, "resetRequest", null);
tslib_1.__decorate([
    (0, common_1.Post)('reset-confirm'),
    (0, common_1.HttpCode)(204),
    tslib_1.__param(0, (0, common_1.Body)()),
    tslib_1.__param(1, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [Object, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], AuthController.prototype, "resetConfirm", null);
exports.AuthController = AuthController = tslib_1.__decorate([
    (0, common_1.Controller)('api/auth'),
    tslib_1.__param(0, (0, common_1.Inject)(auth_service_1.AuthService)),
    tslib_1.__metadata("design:paramtypes", [auth_service_1.AuthService])
], AuthController);
let AccountController = class AccountController {
    constructor(_auth) {
        this._auth = _auth;
    }
    async deleteAccount(req) {
        try {
            await this._auth.deleteAccount(getUserId(req), getAuditContext(req));
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
};
exports.AccountController = AccountController;
tslib_1.__decorate([
    (0, common_1.Delete)(),
    (0, common_1.HttpCode)(204),
    tslib_1.__param(0, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [Object]),
    tslib_1.__metadata("design:returntype", Promise)
], AccountController.prototype, "deleteAccount", null);
exports.AccountController = AccountController = tslib_1.__decorate([
    (0, common_1.Controller)('api/account'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    tslib_1.__param(0, (0, common_1.Inject)(auth_service_1.AuthService)),
    tslib_1.__metadata("design:paramtypes", [auth_service_1.AuthService])
], AccountController);
let UserController = class UserController {
    constructor(_users) {
        this._users = _users;
    }
    async updateTimezone(body, req) {
        var _a;
        try {
            const parsed = schemas_1.TIMEZONE_SCHEMA.safeParse(body);
            if (!parsed.success) {
                const firstIssue = parsed.error.issues[0];
                throw new error_mapper_1.ServiceError('VALIDATION_ERROR', `Invalid timezone input: ${(_a = firstIssue === null || firstIssue === void 0 ? void 0 : firstIssue.message) !== null && _a !== void 0 ? _a : 'unknown error'}`);
            }
            await this._users.updateTimezone(getUserId(req), parsed.data.timezoneName);
            return { ok: true };
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
    async updateEmailNotifications(body, req) {
        var _a;
        try {
            const parsed = schemas_1.EMAIL_NOTIFICATIONS_SCHEMA.safeParse(body);
            if (!parsed.success) {
                const firstIssue = parsed.error.issues[0];
                throw new error_mapper_1.ServiceError('VALIDATION_ERROR', `Invalid notification prefs: ${(_a = firstIssue === null || firstIssue === void 0 ? void 0 : firstIssue.message) !== null && _a !== void 0 ? _a : 'unknown error'}`);
            }
            await this._users.updateEmailNotifications(getUserId(req), parsed.data);
            return { ok: true };
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
};
exports.UserController = UserController;
tslib_1.__decorate([
    (0, common_1.Post)('timezone'),
    (0, common_1.HttpCode)(200),
    tslib_1.__param(0, (0, common_1.Body)()),
    tslib_1.__param(1, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [Object, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], UserController.prototype, "updateTimezone", null);
tslib_1.__decorate([
    (0, common_1.Post)('notifications'),
    (0, common_1.HttpCode)(200),
    tslib_1.__param(0, (0, common_1.Body)()),
    tslib_1.__param(1, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [Object, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], UserController.prototype, "updateEmailNotifications", null);
exports.UserController = UserController = tslib_1.__decorate([
    (0, common_1.Controller)('api/user'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    tslib_1.__param(0, (0, common_1.Inject)(users_repository_1.UserRepository)),
    tslib_1.__metadata("design:paramtypes", [users_repository_1.UserRepository])
], UserController);
//# sourceMappingURL=auth.controller.js.map