"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AdminGuard = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const jwt_auth_guard_1 = require("../auth/guards/jwt-auth.guard");
const error_mapper_1 = require("../../../../../libraries/nestjs-libraries/src/services/error.mapper");
let AdminGuard = class AdminGuard extends jwt_auth_guard_1.JwtAuthGuard {
    constructor() {
        super(...arguments);
        this._adminLogger = new common_1.Logger('AdminGuard');
    }
    handleRequest(err, user, info, context, status) {
        const authenticated = super.handleRequest(err, user, info, context, status);
        const role = user === null || user === void 0 ? void 0 : user.role;
        if (role !== 'ADMIN') {
            const req = context.switchToHttp().getRequest();
            const method = (req === null || req === void 0 ? void 0 : req.method) || '?';
            const url = (req === null || req === void 0 ? void 0 : req.url) || '?';
            this._adminLogger.warn(`${method} ${url} → 403 (role=${role !== null && role !== void 0 ? role : 'none'})`);
            throw new error_mapper_1.ServiceError('FORBIDDEN', 'Admin access required');
        }
        return authenticated;
    }
};
exports.AdminGuard = AdminGuard;
exports.AdminGuard = AdminGuard = tslib_1.__decorate([
    (0, common_1.Injectable)()
], AdminGuard);
//# sourceMappingURL=admin.guard.js.map