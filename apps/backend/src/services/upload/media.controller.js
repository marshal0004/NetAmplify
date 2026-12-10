"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MediaController = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const jwt_auth_guard_1 = require("../auth/guards/jwt-auth.guard");
const storage_interface_1 = require("../../../../../libraries/nestjs-libraries/src/upload/storage.interface");
const error_mapper_1 = require("../../../../../libraries/nestjs-libraries/src/services/error.mapper");
function getUserId(req) {
    const user = req.user;
    if (!(user === null || user === void 0 ? void 0 : user.id)) {
        throw new error_mapper_1.ServiceError('UNAUTHENTICATED', 'Authentication required');
    }
    return user.id;
}
let MediaController = class MediaController {
    constructor(storage) {
        this.storage = storage;
    }
    async list(req) {
        const userId = getUserId(req);
        try {
            return await this.storage.listUserMedia(userId);
        }
        catch (_a) {
            return [];
        }
    }
    async delete(filename, req) {
        const userId = getUserId(req);
        try {
            if (!filename ||
                filename.includes('/') ||
                filename.includes('\\') ||
                filename.includes('..')) {
                throw new error_mapper_1.ServiceError('VALIDATION_ERROR', 'Invalid filename');
            }
            if (!filename.startsWith(`${userId}-`)) {
                throw new error_mapper_1.ServiceError('NOT_FOUND', 'Media not found');
            }
            await this.storage.deleteUserFile(userId, filename);
        }
        catch (e) {
            const msg = e instanceof Error ? e.message : String(e);
            if (msg.includes('Not found') || msg.includes('NotFound')) {
                throw new error_mapper_1.ServiceError('NOT_FOUND', 'Media not found');
            }
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
};
exports.MediaController = MediaController;
tslib_1.__decorate([
    (0, common_1.Get)(),
    (0, common_1.HttpCode)(200),
    tslib_1.__param(0, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [Object]),
    tslib_1.__metadata("design:returntype", Promise)
], MediaController.prototype, "list", null);
tslib_1.__decorate([
    (0, common_1.Delete)(':filename'),
    (0, common_1.HttpCode)(204),
    tslib_1.__param(0, (0, common_1.Param)('filename')),
    tslib_1.__param(1, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [String, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], MediaController.prototype, "delete", null);
exports.MediaController = MediaController = tslib_1.__decorate([
    (0, common_1.Controller)('api/media'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    tslib_1.__param(0, (0, common_1.Inject)(storage_interface_1.STORAGE_PROVIDER)),
    tslib_1.__metadata("design:paramtypes", [Object])
], MediaController);
//# sourceMappingURL=media.controller.js.map