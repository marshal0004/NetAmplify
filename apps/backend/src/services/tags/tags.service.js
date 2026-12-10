"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TagsService = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const tags_repository_1 = require("../../../../../libraries/nestjs-libraries/src/database/prisma/tags/tags.repository");
const postcards_repository_1 = require("../../../../../libraries/nestjs-libraries/src/database/prisma/postcards/postcards.repository");
const error_mapper_1 = require("../../../../../libraries/nestjs-libraries/src/services/error.mapper");
const schemas_1 = require("../../../../../libraries/nestjs-libraries/src/validation/schemas");
function toView(tag) {
    return {
        id: tag.id,
        name: tag.name,
        color: tag.color,
        createdAt: tag.createdAt.toISOString(),
        postCardIds: tag.postCardTags.map((t) => t.postCardId),
    };
}
let TagsService = class TagsService {
    constructor(_tags, _postCardTags, _postcards) {
        this._tags = _tags;
        this._postCardTags = _postCardTags;
        this._postcards = _postcards;
    }
    async list(userId) {
        const tags = await this._tags.listByUser(userId);
        return tags.map(toView);
    }
    async create(userId, rawInput) {
        const parsed = schemas_1.TAG_CREATE_SCHEMA.safeParse(rawInput);
        if (!parsed.success) {
            throw new error_mapper_1.ServiceError('VALIDATION_ERROR', 'Invalid tag input', undefined, parsed.error);
        }
        const input = parsed.data;
        if (!input.name) {
            throw new error_mapper_1.ServiceError('VALIDATION_ERROR', 'Invalid tag input', {
                name: 'Name is required',
            });
        }
        const existing = await this._tags.findByName(userId, input.name);
        if (existing) {
            throw new error_mapper_1.ServiceError('CONFLICT', `Tag "${input.name}" already exists — tag names must be unique`);
        }
        const tag = await this._tags.create(userId, {
            name: input.name,
            color: input.color,
        });
        return toView(tag);
    }
    async update(userId, id, rawInput) {
        const parsed = schemas_1.TAG_UPDATE_SCHEMA.safeParse(rawInput);
        if (!parsed.success) {
            throw new error_mapper_1.ServiceError('VALIDATION_ERROR', 'Invalid tag update input', undefined, parsed.error);
        }
        const input = parsed.data;
        if (!input.name && !input.color) {
            throw new error_mapper_1.ServiceError('VALIDATION_ERROR', 'Nothing to update — provide name and/or color');
        }
        if (input.name !== undefined && !input.name) {
            throw new error_mapper_1.ServiceError('VALIDATION_ERROR', 'Invalid tag update input', {
                name: 'Name is required',
            });
        }
        const tag = await this._tags.findById(userId, id);
        if (!tag) {
            throw new error_mapper_1.ServiceError('NOT_FOUND', `Tag ${id} not found`);
        }
        if (input.name && input.name !== tag.name) {
            const clash = await this._tags.findByName(userId, input.name);
            if (clash && clash.id !== id) {
                throw new error_mapper_1.ServiceError('CONFLICT', `Tag "${input.name}" already exists — tag names must be unique`);
            }
        }
        const updated = await this._tags.update(userId, id, Object.assign(Object.assign({}, (input.name ? { name: input.name } : {})), (input.color ? { color: input.color } : {})));
        if (!updated) {
            throw new error_mapper_1.ServiceError('NOT_FOUND', `Tag ${id} not found`);
        }
        return toView(updated);
    }
    async delete(userId, id) {
        const deleted = await this._tags.deleteById(userId, id);
        if (!deleted) {
            throw new error_mapper_1.ServiceError('NOT_FOUND', `Tag ${id} not found`);
        }
    }
    async attach(userId, postCardId, rawInput) {
        const parsed = schemas_1.POSTCARD_TAG_ATTACH_SCHEMA.safeParse(rawInput);
        if (!parsed.success) {
            throw new error_mapper_1.ServiceError('VALIDATION_ERROR', 'Invalid attach input', undefined, parsed.error);
        }
        const input = parsed.data;
        const postCard = await this._postcards.findById(userId, postCardId);
        if (!postCard) {
            throw new error_mapper_1.ServiceError('NOT_FOUND', `PostCard ${postCardId} not found`);
        }
        const tag = await this._tags.findById(userId, input.tagId);
        if (!tag) {
            throw new error_mapper_1.ServiceError('NOT_FOUND', `Tag ${input.tagId} not found`);
        }
        const existing = await this._postCardTags.findExisting(postCardId, input.tagId);
        if (existing) {
            return { ok: true };
        }
        await this._postCardTags.create(postCardId, input.tagId);
        return { ok: true };
    }
    async detach(userId, postCardId, tagId) {
        const postCard = await this._postcards.findById(userId, postCardId);
        if (!postCard) {
            throw new error_mapper_1.ServiceError('NOT_FOUND', `PostCard ${postCardId} not found`);
        }
        const tag = await this._tags.findById(userId, tagId);
        if (!tag) {
            throw new error_mapper_1.ServiceError('NOT_FOUND', `Tag ${tagId} not found`);
        }
        const detached = await this._postCardTags.deleteById(postCardId, tagId);
        if (!detached) {
            throw new error_mapper_1.ServiceError('NOT_FOUND', `Tag ${tagId} is not attached to PostCard ${postCardId}`);
        }
    }
};
exports.TagsService = TagsService;
exports.TagsService = TagsService = tslib_1.__decorate([
    (0, common_1.Injectable)(),
    tslib_1.__param(0, (0, common_1.Inject)(tags_repository_1.TagRepository)),
    tslib_1.__param(1, (0, common_1.Inject)(tags_repository_1.PostCardTagRepository)),
    tslib_1.__param(2, (0, common_1.Inject)(postcards_repository_1.PostCardRepository)),
    tslib_1.__metadata("design:paramtypes", [tags_repository_1.TagRepository,
        tags_repository_1.PostCardTagRepository,
        postcards_repository_1.PostCardRepository])
], TagsService);
//# sourceMappingURL=tags.service.js.map