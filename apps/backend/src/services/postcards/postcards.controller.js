"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PostCardController = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const postcards_service_1 = require("../../../../../libraries/nestjs-libraries/src/database/prisma/postcards/postcards.service");
const ai_service_1 = require("../../../../../libraries/nestjs-libraries/src/ai/ai.service");
const jwt_auth_guard_1 = require("../auth/guards/jwt-auth.guard");
const error_mapper_1 = require("../../../../../libraries/nestjs-libraries/src/services/error.mapper");
const schemas_1 = require("../../../../../libraries/nestjs-libraries/src/validation/schemas");
function getUserId(req) {
    const user = req.user;
    if (!(user === null || user === void 0 ? void 0 : user.id)) {
        throw new error_mapper_1.ServiceError('UNAUTHENTICATED', 'Authentication required');
    }
    return user.id;
}
let PostCardController = class PostCardController {
    constructor(_postcards, _ai) {
        this._postcards = _postcards;
        this._ai = _ai;
    }
    async list(page = '1', pageSize = '12', req) {
        try {
            const p = Math.max(1, parseInt(page, 10) || 1);
            const ps = Math.min(50, Math.max(1, parseInt(pageSize, 10) || 12));
            return await this._postcards.list(getUserId(req), p, ps);
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
    async get(id, req) {
        try {
            return await this._postcards.get(getUserId(req), id);
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
    async create(body, req) {
        try {
            return await this._postcards.create(getUserId(req), body);
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
    async update(id, body, req) {
        try {
            return await this._postcards.update(getUserId(req), id, body);
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
    async delete(id, req) {
        try {
            await this._postcards.delete(getUserId(req), id);
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
    async preview(id, platformParam, req) {
        try {
            if (!platformParam) {
                throw new error_mapper_1.ServiceError('VALIDATION_ERROR', 'platform query param is required');
            }
            const platform = parsePlatformParam(platformParam);
            return await this._postcards.preview(getUserId(req), id, platform);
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
};
exports.PostCardController = PostCardController;
tslib_1.__decorate([
    (0, common_1.Get)(),
    (0, common_1.HttpCode)(200),
    tslib_1.__param(0, (0, common_1.Query)('page')),
    tslib_1.__param(1, (0, common_1.Query)('pageSize')),
    tslib_1.__param(2, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [String, String, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], PostCardController.prototype, "list", null);
tslib_1.__decorate([
    (0, common_1.Get)(':id'),
    (0, common_1.HttpCode)(200),
    tslib_1.__param(0, (0, common_1.Param)('id')),
    tslib_1.__param(1, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [String, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], PostCardController.prototype, "get", null);
tslib_1.__decorate([
    (0, common_1.Post)(),
    (0, common_1.HttpCode)(201),
    tslib_1.__param(0, (0, common_1.Body)()),
    tslib_1.__param(1, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [Object, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], PostCardController.prototype, "create", null);
tslib_1.__decorate([
    (0, common_1.Patch)(':id'),
    (0, common_1.HttpCode)(200),
    tslib_1.__param(0, (0, common_1.Param)('id')),
    tslib_1.__param(1, (0, common_1.Body)()),
    tslib_1.__param(2, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [String, Object, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], PostCardController.prototype, "update", null);
tslib_1.__decorate([
    (0, common_1.Delete)(':id'),
    (0, common_1.HttpCode)(204),
    tslib_1.__param(0, (0, common_1.Param)('id')),
    tslib_1.__param(1, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [String, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], PostCardController.prototype, "delete", null);
tslib_1.__decorate([
    (0, common_1.Get)(':id/preview'),
    (0, common_1.HttpCode)(200),
    tslib_1.__param(0, (0, common_1.Param)('id')),
    tslib_1.__param(1, (0, common_1.Query)('platform')),
    tslib_1.__param(2, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [String, String, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], PostCardController.prototype, "preview", null);
tslib_1.__decorate([
    (0, common_1.Post)(':id/generate-ai-content'),
    (0, common_1.HttpCode)(200),
    tslib_1.__param(0, (0, common_1.Param)('id')),
    tslib_1.__param(1, (0, common_1.Body)()),
    tslib_1.__param(2, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [String, Object, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], PostCardController.prototype, "generateAiContent", null);
exports.PostCardController = PostCardController = tslib_1.__decorate([
    (0, common_1.Controller)('api/postcards'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    tslib_1.__param(0, (0, common_1.Inject)(postcards_service_1.PostCardService)),
    tslib_1.__param(1, (0, common_1.Inject)(ai_service_1.AiService)),
    tslib_1.__metadata("design:paramtypes", [postcards_service_1.PostCardService,
        ai_service_1.AiService])
], PostCardController);
function parsePlatformParam(raw) {
    const parsed = schemas_1.PLATFORM_SCHEMA.safeParse(raw.toUpperCase());
    if (!parsed.success) {
        throw new error_mapper_1.ServiceError('VALIDATION_ERROR', `Unknown platform: "${raw}". Must be one of: DISCORD, DEVTO, TELEGRAM, BLUESKY, TWITTER, LINKEDIN, MASTODON, WORDPRESS, TWITTER_COOKIE, FACEBOOK, INSTAGRAM, YOUTUBE, THREADS.`);
    }
    return parsed.data;
}
//# sourceMappingURL=postcards.controller.js.map