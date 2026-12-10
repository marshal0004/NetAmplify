"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PublicApiController = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const platform_express_1 = require("@nestjs/platform-express");
const fs_1 = require("fs");
const common_2 = require("@nestjs/common");
const publish_service_1 = require("../publish/publish.service");
const upload_controller_1 = require("../upload/upload.controller");
const storage_interface_1 = require("../../../../../libraries/nestjs-libraries/src/upload/storage.interface");
const postcards_service_1 = require("../../../../../libraries/nestjs-libraries/src/database/prisma/postcards/postcards.service");
const ai_service_1 = require("../../../../../libraries/nestjs-libraries/src/ai/ai.service");
const connections_service_1 = require("../../../../../libraries/nestjs-libraries/src/database/prisma/connections/connections.service");
const schemas_1 = require("../../../../../libraries/nestjs-libraries/src/validation/schemas");
const api_key_guard_1 = require("./api-key.guard");
const error_mapper_1 = require("../../../../../libraries/nestjs-libraries/src/services/error.mapper");
function getUserId(req) {
    const user = req.user;
    if (!(user === null || user === void 0 ? void 0 : user.id)) {
        throw new error_mapper_1.ServiceError('UNAUTHENTICATED', 'Authentication required');
    }
    return user.id;
}
let PublicApiController = class PublicApiController {
    constructor(_publish, _postcards, _ai, _conn, _storage) {
        this._publish = _publish;
        this._postcards = _postcards;
        this._ai = _ai;
        this._conn = _conn;
        this._storage = _storage;
    }
    async list(page = '1', pageSize = '20', status = '', req) {
        try {
            const p = Math.max(1, Number.parseInt(page, 10) || 1);
            const ps = Math.min(50, Math.max(1, Number.parseInt(pageSize, 10) || 20));
            const filters = status ? { status: status.toUpperCase() } : {};
            return await this._publish.list(getUserId(req), p, ps, filters);
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
    async cancel(id, req) {
        try {
            await this._publish.cancel(getUserId(req), id);
            return { ok: true, id, status: 'CANCELLED' };
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
    async upload(file, req) {
        if (!file) {
            throw new common_2.BadRequestException('No file found in upload. Use field name "file" (multipart/form-data).');
        }
        if (file.size > upload_controller_1.MAX_FILE_SIZE) {
            try {
                (0, fs_1.unlinkSync)(file.path);
            }
            catch (_a) {
            }
            throw new common_2.PayloadTooLargeException(`File too large. Max size: ${upload_controller_1.MAX_FILE_SIZE / 1024 / 1024}MB`);
        }
        try {
            const stored = await this._storage.uploadFile(file, getUserId(req));
            return {
                url: stored.url,
                filename: stored.filename,
                size: stored.size,
                mimeType: stored.mimeType,
            };
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
    async vision(body, req) {
        try {
            void req;
            const b = (body || {});
            const urls = Array.isArray(b.mediaUrls)
                ? b.mediaUrls
                    .filter((u) => typeof u === 'string' && u.length > 0)
                : [];
            if (typeof b.imageUrl === 'string' && b.imageUrl.length > 0) {
                urls.unshift(b.imageUrl);
            }
            if (!urls.length) {
                throw new error_mapper_1.ServiceError('VALIDATION_ERROR', 'No image provided — send { "imageUrl": "..." } (the URL returned by POST /api/public/v1/uploads)');
            }
            return await this._ai.describeMedia(urls);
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
    async connections(req) {
        try {
            return await this._conn.list(getUserId(req));
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
    async listPostCards(page = '1', pageSize = '20', req) {
        try {
            const p = Math.max(1, Number.parseInt(page, 10) || 1);
            const ps = Math.min(50, Math.max(1, Number.parseInt(pageSize, 10) || 20));
            return await this._postcards.list(getUserId(req), p, ps);
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
    async createPostCard(body, req) {
        try {
            return await this._postcards.create(getUserId(req), body);
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
    async generateAiContent(id, body, req) {
        try {
            const parsed = schemas_1.GENERATE_AI_CONTENT_SCHEMA.safeParse(body);
            if (!parsed.success) {
                const firstIssue = parsed.error.issues[0];
                throw new error_mapper_1.ServiceError('VALIDATION_ERROR', firstIssue
                    ? `Invalid generate-ai-content input: ${firstIssue.path.join('.') || 'input'} — ${firstIssue.message}`
                    : 'Invalid generate-ai-content input');
            }
            const userId = getUserId(req);
            const card = await this._postcards.get(userId, id);
            if (!card) {
                throw new error_mapper_1.ServiceError('NOT_FOUND', `PostCard ${id} not found`);
            }
            const content = await this._ai.generatePerPlatformContent({
                title: card.title,
                summary: card.summary,
                description: card.description,
                mediaUrls: [
                    ...(card.imageUrl ? [card.imageUrl] : []),
                    ...(card.mediaUrls || []),
                ],
                platforms: parsed.data.platforms,
            });
            return { content };
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
    async publish(postCardId, body, req) {
        try {
            return await this._publish.publish(getUserId(req), postCardId, body);
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
};
exports.PublicApiController = PublicApiController;
tslib_1.__decorate([
    (0, common_1.Get)('posts'),
    (0, common_1.HttpCode)(200),
    tslib_1.__param(0, (0, common_1.Query)('page')),
    tslib_1.__param(1, (0, common_1.Query)('pageSize')),
    tslib_1.__param(2, (0, common_1.Query)('status')),
    tslib_1.__param(3, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [String, String, String, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], PublicApiController.prototype, "list", null);
tslib_1.__decorate([
    (0, common_1.Delete)('posts/:id'),
    (0, common_1.HttpCode)(200),
    tslib_1.__param(0, (0, common_1.Param)('id')),
    tslib_1.__param(1, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [String, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], PublicApiController.prototype, "cancel", null);
tslib_1.__decorate([
    (0, common_1.Post)('uploads'),
    (0, common_1.HttpCode)(200),
    (0, common_1.UseInterceptors)((0, platform_express_1.FileInterceptor)('file', {
        storage: upload_controller_1.uploadStorage,
        fileFilter: upload_controller_1.uploadFileFilter,
        limits: upload_controller_1.uploadLimits,
    })),
    tslib_1.__param(0, (0, common_1.UploadedFile)()),
    tslib_1.__param(1, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [Object, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], PublicApiController.prototype, "upload", null);
tslib_1.__decorate([
    (0, common_1.Post)('ai/vision'),
    (0, common_1.HttpCode)(200),
    tslib_1.__param(0, (0, common_1.Body)()),
    tslib_1.__param(1, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [Object, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], PublicApiController.prototype, "vision", null);
tslib_1.__decorate([
    (0, common_1.Get)('posts/:id'),
    (0, common_1.HttpCode)(200),
    tslib_1.__param(0, (0, common_1.Param)('id')),
    tslib_1.__param(1, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [String, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], PublicApiController.prototype, "get", null);
tslib_1.__decorate([
    (0, common_1.Get)('connections'),
    (0, common_1.HttpCode)(200),
    tslib_1.__param(0, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [Object]),
    tslib_1.__metadata("design:returntype", Promise)
], PublicApiController.prototype, "connections", null);
tslib_1.__decorate([
    (0, common_1.Get)('postcards'),
    (0, common_1.HttpCode)(200),
    tslib_1.__param(0, (0, common_1.Query)('page')),
    tslib_1.__param(1, (0, common_1.Query)('pageSize')),
    tslib_1.__param(2, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [String, String, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], PublicApiController.prototype, "listPostCards", null);
tslib_1.__decorate([
    (0, common_1.Post)('postcards'),
    (0, common_1.HttpCode)(201),
    tslib_1.__param(0, (0, common_1.Body)()),
    tslib_1.__param(1, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [Object, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], PublicApiController.prototype, "createPostCard", null);
tslib_1.__decorate([
    (0, common_1.Post)('postcards/:id/generate-ai-content'),
    (0, common_1.HttpCode)(200),
    tslib_1.__param(0, (0, common_1.Param)('id')),
    tslib_1.__param(1, (0, common_1.Body)()),
    tslib_1.__param(2, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [String, Object, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], PublicApiController.prototype, "generateAiContent", null);
tslib_1.__decorate([
    (0, common_1.Post)('postcards/:id/publish'),
    (0, common_1.HttpCode)(201),
    tslib_1.__param(0, (0, common_1.Param)('id')),
    tslib_1.__param(1, (0, common_1.Body)()),
    tslib_1.__param(2, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [String, Object, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], PublicApiController.prototype, "publish", null);
exports.PublicApiController = PublicApiController = tslib_1.__decorate([
    (0, common_1.Controller)('api/public/v1'),
    (0, common_1.UseGuards)(api_key_guard_1.ApiKeyAuthGuard),
    tslib_1.__param(0, (0, common_1.Inject)(publish_service_1.PublishService)),
    tslib_1.__param(1, (0, common_1.Inject)(postcards_service_1.PostCardService)),
    tslib_1.__param(2, (0, common_1.Inject)(ai_service_1.AiService)),
    tslib_1.__param(3, (0, common_1.Inject)(connections_service_1.ConnectionsService)),
    tslib_1.__param(4, (0, common_1.Inject)(storage_interface_1.STORAGE_PROVIDER)),
    tslib_1.__metadata("design:paramtypes", [publish_service_1.PublishService,
        postcards_service_1.PostCardService,
        ai_service_1.AiService,
        connections_service_1.ConnectionsService, Object])
], PublicApiController);
//# sourceMappingURL=public-api.controller.js.map