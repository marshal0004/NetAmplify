"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ApiKeysController = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const api_keys_repository_1 = require("../../../../../libraries/nestjs-libraries/src/database/prisma/api-keys/api-keys.repository");
const schemas_1 = require("../../../../../libraries/nestjs-libraries/src/validation/schemas");
const jwt_auth_guard_1 = require("../auth/guards/jwt-auth.guard");
const error_mapper_1 = require("../../../../../libraries/nestjs-libraries/src/services/error.mapper");
function getUserId(req) {
    const user = req.user;
    if (!(user === null || user === void 0 ? void 0 : user.id)) {
        throw new error_mapper_1.ServiceError('UNAUTHENTICATED', 'Authentication required');
    }
    return user.id;
}
let ApiKeysController = class ApiKeysController {
    constructor(_apiKeys) {
        this._apiKeys = _apiKeys;
    }
    async list(req) {
        try {
            return await this._apiKeys.listByUser(getUserId(req));
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
    async create(body, req) {
        var _a;
        try {
            const parsed = schemas_1.API_KEY_CREATE_SCHEMA.safeParse(body);
            if (!parsed.success) {
                const firstIssue = parsed.error.issues[0];
                throw new error_mapper_1.ServiceError('VALIDATION_ERROR', `Invalid API key input: ${(_a = firstIssue === null || firstIssue === void 0 ? void 0 : firstIssue.message) !== null && _a !== void 0 ? _a : 'unknown error'}`);
            }
            return await this._apiKeys.createApiKey(getUserId(req), parsed.data.name);
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
    async revoke(id, req) {
        try {
            const revoked = await this._apiKeys.revoke(getUserId(req), id);
            if (!revoked) {
                throw new error_mapper_1.ServiceError('NOT_FOUND', `API key ${id} not found`);
            }
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
};
exports.ApiKeysController = ApiKeysController;
tslib_1.__decorate([
    (0, common_1.Get)(),
    (0, common_1.HttpCode)(200),
    tslib_1.__param(0, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [Object]),
    tslib_1.__metadata("design:returntype", Promise)
], ApiKeysController.prototype, "list", null);
tslib_1.__decorate([
    (0, common_1.Post)(),
    (0, common_1.HttpCode)(201),
    tslib_1.__param(0, (0, common_1.Body)()),
    tslib_1.__param(1, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [Object, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], ApiKeysController.prototype, "create", null);
tslib_1.__decorate([
    (0, common_1.Delete)(':id'),
    (0, common_1.HttpCode)(204),
    tslib_1.__param(0, (0, common_1.Param)('id')),
    tslib_1.__param(1, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [String, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], ApiKeysController.prototype, "revoke", null);
exports.ApiKeysController = ApiKeysController = tslib_1.__decorate([
    (0, common_1.Controller)('api/api-keys'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    tslib_1.__param(0, (0, common_1.Inject)(api_keys_repository_1.ApiKeysRepository)),
    tslib_1.__metadata("design:paramtypes", [api_keys_repository_1.ApiKeysRepository])
], ApiKeysController);
//# sourceMappingURL=api-keys.controller.js.map