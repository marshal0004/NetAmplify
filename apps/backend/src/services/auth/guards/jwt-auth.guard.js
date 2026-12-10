"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.JwtAuthGuard = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const passport_1 = require("@nestjs/passport");
const error_mapper_1 = require("../../../../../../libraries/nestjs-libraries/src/services/error.mapper");
let JwtAuthGuard = class JwtAuthGuard extends (0, passport_1.AuthGuard)('jwt') {
    constructor() {
        super(...arguments);
        this._logger = new common_1.Logger('JwtAuthGuard');
    }
    handleRequest(err, user, info, context, _status) {
        if (err || !user) {
            const req = context.switchToHttp().getRequest();
            const method = (req === null || req === void 0 ? void 0 : req.method) || '?';
            const url = (req === null || req === void 0 ? void 0 : req.url) || '?';
            const reason = info instanceof Error ? info.message : String(info || 'unknown');
            this._logger.warn(`${method} ${url} → 401 (${reason})`);
            throw new error_mapper_1.ServiceError('UNAUTHENTICATED', 'Authentication required');
        }
        return user;
    }
};
exports.JwtAuthGuard = JwtAuthGuard;
exports.JwtAuthGuard = JwtAuthGuard = tslib_1.__decorate([
    (0, common_1.Injectable)()
], JwtAuthGuard);
//# sourceMappingURL=jwt-auth.guard.js.map