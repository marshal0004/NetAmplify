"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PostCardService = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const postcards_repository_1 = require("./postcards.repository");
const error_mapper_1 = require("../../../services/error.mapper");
const schemas_1 = require("../../../validation/schemas");
const format_engine_1 = require("../../../format-engine");
function toView(card) {
    return {
        id: card.id,
        title: card.title,
        summary: card.summary,
        description: card.description,
        techStack: card.techStack,
        repoUrl: card.repoUrl,
        liveUrl: card.liveUrl,
        imageUrl: card.imageUrl,
        mediaUrls: card.mediaUrls,
        createdAt: card.createdAt.toISOString(),
        updatedAt: card.updatedAt.toISOString(),
    };
}
let PostCardService = class PostCardService {
    constructor(_repo) {
        this._repo = _repo;
    }
    async list(userId, page = 1, pageSize = 12) {
        const result = await this._repo.listByUser(userId, page, pageSize);
        return { items: result.items.map(toView), total: result.total, page: result.page, pageSize: result.pageSize };
    }
    async get(userId, id) {
        const card = await this._repo.findById(userId, id);
        if (!card) {
            throw new error_mapper_1.ServiceError('NOT_FOUND', `PostCard ${id} not found`);
        }
        return toView(card);
    }
    async create(userId, rawInput) {
        const parsed = schemas_1.POSTCARD_CREATE_SCHEMA.safeParse(rawInput);
        if (!parsed.success) {
            throw new error_mapper_1.ServiceError('VALIDATION_ERROR', 'Invalid PostCard input', undefined, parsed.error);
        }
        const input = parsed.data;
        const card = await this._repo.create(userId, {
            title: input.title,
            summary: input.summary,
            description: input.description,
            techStack: input.techStack,
            repoUrl: input.repoUrl || undefined,
            liveUrl: input.liveUrl || undefined,
            imageUrl: input.imageUrl || undefined,
            mediaUrls: input.mediaUrls,
        });
        return toView(card);
    }
    async update(userId, id, rawInput) {
        const parsed = schemas_1.POSTCARD_UPDATE_SCHEMA.safeParse(rawInput);
        if (!parsed.success) {
            throw new error_mapper_1.ServiceError('VALIDATION_ERROR', 'Invalid PostCard update input', undefined, parsed.error);
        }
        const input = parsed.data;
        const card = await this._repo.update(userId, id, {
            title: input.title,
            summary: input.summary,
            description: input.description,
            techStack: input.techStack,
            repoUrl: input.repoUrl === undefined ? undefined : (input.repoUrl || null),
            liveUrl: input.liveUrl === undefined ? undefined : (input.liveUrl || null),
            imageUrl: input.imageUrl === undefined ? undefined : (input.imageUrl || null),
            mediaUrls: input.mediaUrls,
        });
        if (!card) {
            throw new error_mapper_1.ServiceError('NOT_FOUND', `PostCard ${id} not found`);
        }
        return toView(card);
    }
    async delete(userId, id) {
        const deleted = await this._repo.delete(userId, id);
        if (!deleted) {
            throw new error_mapper_1.ServiceError('NOT_FOUND', `PostCard ${id} not found`);
        }
    }
    async preview(userId, id, platform) {
        var _a, _b, _c;
        const card = await this._repo.findById(userId, id);
        if (!card) {
            throw new error_mapper_1.ServiceError('NOT_FOUND', `PostCard ${id} not found`);
        }
        const formatInput = {
            title: card.title,
            summary: card.summary,
            description: card.description,
            techStack: card.techStack,
            repoUrl: (_a = card.repoUrl) !== null && _a !== void 0 ? _a : undefined,
            liveUrl: (_b = card.liveUrl) !== null && _b !== void 0 ? _b : undefined,
            imageUrl: (_c = card.imageUrl) !== null && _c !== void 0 ? _c : undefined,
        };
        const formatted = (0, format_engine_1.formatForPlatform)(platform, formatInput, null);
        return {
            platform,
            formatted: {
                title: formatted.title,
                body: formatted.body,
                url: formatted.url,
                hashtags: formatted.hashtags,
                charCount: formatted.charCount,
                limit: formatted.limit,
            },
        };
    }
};
exports.PostCardService = PostCardService;
exports.PostCardService = PostCardService = tslib_1.__decorate([
    (0, common_1.Injectable)(),
    tslib_1.__param(0, (0, common_1.Inject)(postcards_repository_1.PostCardRepository)),
    tslib_1.__metadata("design:paramtypes", [postcards_repository_1.PostCardRepository])
], PostCardService);
//# sourceMappingURL=postcards.service.js.map