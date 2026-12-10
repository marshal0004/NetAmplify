"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AuthService = exports.RESET_TOKEN_TTL_SECONDS = exports.JWT_EXPIRY_SECONDS = exports.BCRYPT_COST = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const jwt_1 = require("@nestjs/jwt");
const bcrypt = tslib_1.__importStar(require("bcrypt"));
const crypto_1 = require("crypto");
const users_service_1 = require("../../../../../libraries/nestjs-libraries/src/database/prisma/users/users.service");
const audit_service_1 = require("../../../../../libraries/nestjs-libraries/src/database/prisma/audit/audit.service");
const error_mapper_1 = require("../../../../../libraries/nestjs-libraries/src/services/error.mapper");
const schemas_1 = require("../../../../../libraries/nestjs-libraries/src/validation/schemas");
exports.BCRYPT_COST = 10;
exports.JWT_EXPIRY_SECONDS = 7 * 24 * 60 * 60;
exports.RESET_TOKEN_TTL_SECONDS = 60 * 60;
const defaultResetStore = new Map();
let AuthService = class AuthService {
    constructor(_users, _audit, _jwt) {
        this._users = _users;
        this._audit = _audit;
        this._jwt = _jwt;
        this.resetStore = defaultResetStore;
        this.resetTokenSecret =
            process.env.JWT_SECRET || 'fallback-not-for-prod';
        if (this.resetTokenSecret === 'fallback-not-for-prod') {
            console.warn('AuthService: JWT_SECRET not set — using fallback (NOT for production)');
        }
    }
    withResetStore(store) {
        this.resetStore = store;
        return this;
    }
    async signup(rawInput, audit = {}) {
        const parsed = schemas_1.SIGNUP_SCHEMA.safeParse(rawInput);
        if (!parsed.success) {
            const fieldErrors = {};
            for (const issue of parsed.error.issues) {
                const path = issue.path.join('.') || '_';
                if (!fieldErrors[path])
                    fieldErrors[path] = issue.message;
            }
            throw new error_mapper_1.ServiceError('VALIDATION_ERROR', 'Invalid signup input', fieldErrors);
        }
        const input = parsed.data;
        const existing = await this._users.findByEmail(input.email);
        if (existing) {
            throw new error_mapper_1.ServiceError('EMAIL_TAKEN', 'An account already exists for this email');
        }
        const passwordHash = await bcrypt.hash(input.password, exports.BCRYPT_COST);
        const user = await this._users.createWithProfile({
            email: input.email,
            passwordHash,
            name: input.name,
        });
        await this._audit.log({
            userId: user.id,
            action: 'LOGIN',
            ip: audit.ip,
            userAgent: audit.userAgent,
            metadata: { source: 'signup' },
        });
        return this.issueToken(user);
    }
    async login(rawInput, audit = {}) {
        var _a, _b;
        const parsed = schemas_1.LOGIN_SCHEMA.safeParse(rawInput);
        if (!parsed.success) {
            const fieldErrors = {};
            for (const issue of parsed.error.issues) {
                const path = issue.path.join('.') || '_';
                if (!fieldErrors[path])
                    fieldErrors[path] = issue.message;
            }
            throw new error_mapper_1.ServiceError('VALIDATION_ERROR', 'Invalid login input', fieldErrors);
        }
        const input = parsed.data;
        const user = await this._users.findByEmail(input.email);
        const dummyHash = '$2b$10$CwTycUXWue0Thq9StjUM0eJ0BcG4kPpqFCQOKvxq4nWFnZq5y0ZXa';
        const hashToCompare = (_a = user === null || user === void 0 ? void 0 : user.passwordHash) !== null && _a !== void 0 ? _a : dummyHash;
        const ok = await bcrypt.compare(input.password, hashToCompare);
        if (!user || !ok) {
            await this._audit.log({
                userId: (_b = user === null || user === void 0 ? void 0 : user.id) !== null && _b !== void 0 ? _b : null,
                action: 'LOGIN_FAIL',
                ip: audit.ip,
                userAgent: audit.userAgent,
                metadata: { email: input.email },
            });
            throw new error_mapper_1.ServiceError('INVALID_CREDENTIALS', 'Invalid email or password');
        }
        await this._audit.log({
            userId: user.id,
            action: 'LOGIN',
            ip: audit.ip,
            userAgent: audit.userAgent,
            metadata: { source: 'login' },
        });
        return this.issueToken(user);
    }
    issueToken(user) {
        var _a;
        const payload = {
            sub: user.id,
            email: user.email,
        };
        const accessToken = this._jwt.sign(payload, {
            expiresIn: exports.JWT_EXPIRY_SECONDS,
        });
        const decoded = this._jwt.decode(accessToken);
        return {
            user: {
                id: user.id,
                email: user.email,
                name: user.name,
            },
            accessToken,
            expiresAt: (_a = decoded.exp) !== null && _a !== void 0 ? _a : Math.floor(Date.now() / 1000) + exports.JWT_EXPIRY_SECONDS,
        };
    }
    verifyToken(accessToken) {
        try {
            return this._jwt.verify(accessToken);
        }
        catch (e) {
            const msg = e.message;
            if (msg.includes('expired') || msg.includes('jwt expired')) {
                throw new error_mapper_1.ServiceError('TOKEN_EXPIRED', 'Session expired — please log in again');
            }
            throw new error_mapper_1.ServiceError('INVALID_TOKEN', 'Invalid session token');
        }
    }
    async requestPasswordReset(rawInput, audit = {}) {
        const parsed = schemas_1.RESET_REQUEST_SCHEMA.safeParse(rawInput);
        if (!parsed.success) {
            const fieldErrors = {};
            for (const issue of parsed.error.issues) {
                const path = issue.path.join('.') || '_';
                if (!fieldErrors[path])
                    fieldErrors[path] = issue.message;
            }
            throw new error_mapper_1.ServiceError('VALIDATION_ERROR', 'Invalid reset-request input', fieldErrors);
        }
        const input = parsed.data;
        const user = await this._users.findByEmail(input.email);
        if (!user) {
            return null;
        }
        const token = (0, crypto_1.randomBytes)(32).toString('base64url');
        const tokenHash = (0, crypto_1.createHash)('sha256').update(token).digest('hex');
        const expiresAt = Math.floor(Date.now() / 1000) + exports.RESET_TOKEN_TTL_SECONDS;
        this.resetStore.set(user.id, { hash: tokenHash, expiresAt });
        await this._audit.log({
            userId: user.id,
            action: 'TOKEN_FAIL',
            ip: audit.ip,
            userAgent: audit.userAgent,
            metadata: { type: 'password_reset_request' },
        });
        return token;
    }
    async confirmPasswordReset(rawInput, audit = {}) {
        const parsed = schemas_1.RESET_CONFIRM_SCHEMA.safeParse(rawInput);
        if (!parsed.success) {
            const fieldErrors = {};
            for (const issue of parsed.error.issues) {
                const path = issue.path.join('.') || '_';
                if (!fieldErrors[path])
                    fieldErrors[path] = issue.message;
            }
            throw new error_mapper_1.ServiceError('VALIDATION_ERROR', 'Invalid reset-confirm input', fieldErrors);
        }
        const input = parsed.data;
        const tokenHash = (0, crypto_1.createHash)('sha256').update(input.token).digest('hex');
        let matchedUserId = null;
        for (const [userId, record] of this.resetStore.entries()) {
            if (record.hash === tokenHash &&
                record.expiresAt > Math.floor(Date.now() / 1000)) {
                matchedUserId = userId;
                break;
            }
        }
        if (!matchedUserId) {
            throw new error_mapper_1.ServiceError('INVALID_TOKEN', 'Reset token is invalid or expired');
        }
        this.resetStore.delete(matchedUserId);
        const passwordHash = await bcrypt.hash(input.newPassword, exports.BCRYPT_COST);
        await this._users.updatePasswordHash(matchedUserId, passwordHash);
        await this._audit.log({
            userId: matchedUserId,
            action: 'TOKEN_FAIL',
            ip: audit.ip,
            userAgent: audit.userAgent,
            metadata: { type: 'password_reset_complete' },
        });
        return { userId: matchedUserId };
    }
    async getCurrentUser(userId) {
        const user = await this._users.findById(userId);
        if (!user)
            return null;
        return {
            id: user.id,
            email: user.email,
            name: user.name,
            role: user.role,
            timezoneName: user.timezoneName,
            sendSuccessEmails: user.sendSuccessEmails,
            sendFailureEmails: user.sendFailureEmails,
        };
    }
    async deleteAccount(userId, audit = {}) {
        const user = await this._users.findById(userId);
        if (!user) {
            throw new error_mapper_1.ServiceError('NOT_FOUND', 'User not found');
        }
        await this._audit.log({
            userId,
            action: 'ACCOUNT_DELETE',
            ip: audit.ip,
            userAgent: audit.userAgent,
            metadata: { email: user.email },
        });
        await this._users.hardDelete(userId);
    }
};
exports.AuthService = AuthService;
exports.AuthService = AuthService = tslib_1.__decorate([
    (0, common_1.Injectable)(),
    tslib_1.__param(0, (0, common_1.Inject)(users_service_1.UsersService)),
    tslib_1.__param(1, (0, common_1.Inject)(audit_service_1.AuditLogService)),
    tslib_1.__param(2, (0, common_1.Inject)(jwt_1.JwtService)),
    tslib_1.__metadata("design:paramtypes", [users_service_1.UsersService,
        audit_service_1.AuditLogService,
        jwt_1.JwtService])
], AuthService);
//# sourceMappingURL=auth.service.js.map