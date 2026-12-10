"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PostCardTagRepository = exports.TagRepository = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const prisma_service_1 = require("../prisma.service");
let TagRepository = class TagRepository {
    constructor(_prisma) {
        this._prisma = _prisma;
    }
    async listByUser(userId) {
        return this._prisma.tag.findMany({
            where: { userId },
            include: { postCardTags: { select: { postCardId: true } } },
            orderBy: { createdAt: 'desc' },
        });
    }
    async findById(userId, id) {
        return this._prisma.tag.findFirst({
            where: { id, userId },
            include: { postCardTags: { select: { postCardId: true } } },
        });
    }
    async findByName(userId, name) {
        return this._prisma.tag.findFirst({
            where: { userId, name },
        });
    }
    async create(userId, data) {
        return this._prisma.tag.create({
            data: { userId, name: data.name, color: data.color },
            include: { postCardTags: { select: { postCardId: true } } },
        });
    }
    async update(userId, id, data) {
        const existing = await this.findById(userId, id);
        if (!existing)
            return null;
        return this._prisma.tag.update({
            where: { id },
            data,
            include: { postCardTags: { select: { postCardId: true } } },
        });
    }
    async deleteById(userId, id) {
        const existing = await this.findById(userId, id);
        if (!existing)
            return false;
        await this._prisma.tag.delete({ where: { id } });
        return true;
    }
};
exports.TagRepository = TagRepository;
exports.TagRepository = TagRepository = tslib_1.__decorate([
    (0, common_1.Injectable)(),
    tslib_1.__param(0, (0, common_1.Inject)(prisma_service_1.PrismaService)),
    tslib_1.__metadata("design:paramtypes", [prisma_service_1.PrismaService])
], TagRepository);
let PostCardTagRepository = class PostCardTagRepository {
    constructor(_prisma) {
        this._prisma = _prisma;
    }
    async findExisting(postCardId, tagId) {
        return this._prisma.postCardTag.findUnique({
            where: { postCardId_tagId: { postCardId, tagId } },
        });
    }
    async create(postCardId, tagId) {
        return this._prisma.postCardTag.create({
            data: { postCardId, tagId },
        });
    }
    async deleteById(postCardId, tagId) {
        const existing = await this.findExisting(postCardId, tagId);
        if (!existing)
            return false;
        await this._prisma.postCardTag.delete({
            where: { postCardId_tagId: { postCardId, tagId } },
        });
        return true;
    }
};
exports.PostCardTagRepository = PostCardTagRepository;
exports.PostCardTagRepository = PostCardTagRepository = tslib_1.__decorate([
    (0, common_1.Injectable)(),
    tslib_1.__param(0, (0, common_1.Inject)(prisma_service_1.PrismaService)),
    tslib_1.__metadata("design:paramtypes", [prisma_service_1.PrismaService])
], PostCardTagRepository);
//# sourceMappingURL=tags.repository.js.map