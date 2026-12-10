"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AuditLogService = void 0;
exports.sanitizeMetadata = sanitizeMetadata;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const prisma_service_1 = require("../prisma.service");
const SENSITIVE_KEY_PATTERNS = [
    /token/i,
    /secret/i,
    /password/i,
    /\bkey\b/i,
    /cipher/i,
    /hash/i,
    /\bauth\b/i,
    /cookie/i,
    /credential/i,
];
function sanitizeMetadata(input) {
    if (input === null || input === undefined) {
        return {};
    }
    if (typeof input !== 'object' || Array.isArray(input)) {
        return input;
    }
    const sanitized = {};
    for (const [k, v] of Object.entries(input)) {
        if (SENSITIVE_KEY_PATTERNS.some((p) => p.test(k))) {
            sanitized[k] = '[REDACTED]';
        }
        else if (v && typeof v === 'object') {
            sanitized[k] = sanitizeMetadata(v);
        }
        else {
            sanitized[k] = v;
        }
    }
    return sanitized;
}
let AuditLogService = class AuditLogService {
    constructor(_prisma) {
        this._prisma = _prisma;
    }
    async log(params) {
        var _a, _b;
        await this._prisma.auditLog.create({
            data: {
                userId: (_a = params.userId) !== null && _a !== void 0 ? _a : null,
                action: params.action,
                platform: params.platform,
                ip: params.ip,
                userAgent: params.userAgent,
                metadata: sanitizeMetadata((_b = params.metadata) !== null && _b !== void 0 ? _b : {}),
            },
        });
    }
};
exports.AuditLogService = AuditLogService;
exports.AuditLogService = AuditLogService = tslib_1.__decorate([
    (0, common_1.Injectable)(),
    tslib_1.__param(0, (0, common_1.Inject)(prisma_service_1.PrismaService)),
    tslib_1.__metadata("design:paramtypes", [prisma_service_1.PrismaService])
], AuditLogService);
//# sourceMappingURL=audit.service.js.map