"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ApiKeyAuthGuard = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const api_keys_repository_1 = require("../../../../../libraries/nestjs-libraries/src/database/prisma/api-keys/api-keys.repository");
const error_mapper_1 = require("../../../../../libraries/nestjs-libraries/src/services/error.mapper");
let ApiKeyAuthGuard = class ApiKeyAuthGuard {
    constructor(_apiKeys) {
        this._apiKeys = _apiKeys;
    }
    async canActivate(context) {
        const req = context.switchToHttp().getRequest();
        const header = req.headers.authorization;
        const match = header === null || header === void 0 ? void 0 : header.match(new RegExp(`^Bearer\\s+(${api_keys_repository_1.API_KEY_PREFIX}\\S+)$`, 'i'));
        const token = match === null || match === void 0 ? void 0 : match[1];
        if (!token) {
            throw new error_mapper_1.ServiceError('UNAUTHENTICATED', 'No API key found — send "Authorization: Bearer na_..." (create one under Settings → API keys)');
        }
        const resolved = await this._apiKeys.findUserByToken(token);
        if (!resolved) {
            throw new error_mapper_1.ServiceError('UNAUTHENTICATED', 'Invalid API key');
        }
        req.user = {
            id: resolved.userId,
            apiKeyId: resolved.keyId,
        };
        return true;
    }
};
exports.ApiKeyAuthGuard = ApiKeyAuthGuard;
exports.ApiKeyAuthGuard = ApiKeyAuthGuard = tslib_1.__decorate([
    (0, common_1.Injectable)(),
    tslib_1.__param(0, (0, common_1.Inject)(api_keys_repository_1.ApiKeysRepository)),
    tslib_1.__metadata("design:paramtypes", [api_keys_repository_1.ApiKeysRepository])
], ApiKeyAuthGuard);
//# sourceMappingURL=api-key.guard.js.map