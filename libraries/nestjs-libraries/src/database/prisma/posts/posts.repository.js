"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PostTargetRepository = exports.PostRepository = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const prisma_service_1 = require("../prisma.service");
let PostRepository = class PostRepository {
    constructor(_prisma) {
        this._prisma = _prisma;
    }
    async createWithTargets(userId, postCardId, requestId, targets, scheduledAt) {
        return this._prisma.$transaction(async (tx) => {
            const post = await tx.post.create({
                data: Object.assign(Object.assign(Object.assign({ userId,
                    postCardId }, (requestId ? { requestId } : {})), (scheduledAt ? { scheduledAt } : {})), { targets: {
                        create: targets.map((t) => {
                            var _a;
                            return ({
                                platform: t.platform,
                                connectionId: t.connectionId,
                                status: 'QUEUED',
                                options: ((_a = t.options) !== null && _a !== void 0 ? _a : null),
                            });
                        }),
                    } }),
                include: { targets: true },
            });
            return { post, targets: post.targets };
        });
    }
    async findByRequestId(userId, requestId) {
        return this._prisma.post.findFirst({
            where: { requestId, userId },
        });
    }
    async findById(userId, id) {
        return this._prisma.post.findFirst({
            where: { id, userId },
            include: { targets: true, postCard: { select: { id: true, title: true, summary: true, description: true, techStack: true } } },
        });
    }
    async listByUser(userId, page = 1, pageSize = 20, filters = {}) {
        const skip = (page - 1) * pageSize;
        const where = { userId };
        if (filters.platform) {
            where.targets = { some: { platform: filters.platform } };
        }
        if (filters.status) {
            where.targets = { some: { status: filters.status } };
        }
        const [items, total] = await Promise.all([
            this._prisma.post.findMany({
                where,
                include: { targets: true, postCard: { select: { id: true, title: true, summary: true, description: true, techStack: true } } },
                orderBy: { createdAt: 'desc' },
                skip,
                take: pageSize,
            }),
            this._prisma.post.count({ where }),
        ]);
        return { items, total, page, pageSize };
    }
    async updateScheduledAt(userId, id, scheduledAt) {
        const existing = await this.findById(userId, id);
        if (!existing)
            return null;
        return this._prisma.post.update({
            where: { id },
            data: { scheduledAt },
        });
    }
    async deleteById(userId, id) {
        const existing = await this.findById(userId, id);
        if (!existing)
            return false;
        await this._prisma.post.delete({ where: { id } });
        return true;
    }
};
exports.PostRepository = PostRepository;
exports.PostRepository = PostRepository = tslib_1.__decorate([
    (0, common_1.Injectable)(),
    tslib_1.__param(0, (0, common_1.Inject)(prisma_service_1.PrismaService)),
    tslib_1.__metadata("design:paramtypes", [prisma_service_1.PrismaService])
], PostRepository);
let PostTargetRepository = class PostTargetRepository {
    constructor(_prisma) {
        this._prisma = _prisma;
    }
    async findById(postId, targetId) {
        return this._prisma.postTarget.findFirst({
            where: { id: targetId, postId },
        });
    }
    async updateStatus(targetId, status, data = {}) {
        return this._prisma.postTarget.update({
            where: { id: targetId },
            data: {
                status,
                platformPostUrl: data.platformPostUrl,
                platformPostId: data.platformPostId,
                error: data.error,
                errorClass: data.errorClass,
                attempts: data.attempts,
                publishedAt: data.publishedAt,
            },
        });
    }
    async markPublishing(targetId) {
        return this._prisma.postTarget.update({
            where: { id: targetId },
            data: { status: 'PUBLISHING', attempts: { increment: 1 } },
        });
    }
    async markSuccess(targetId, url, platformPostId) {
        return this._prisma.postTarget.update({
            where: { id: targetId },
            data: {
                status: 'SUCCESS',
                platformPostUrl: url,
                platformPostId,
                publishedAt: new Date(),
            },
        });
    }
};
exports.PostTargetRepository = PostTargetRepository;
exports.PostTargetRepository = PostTargetRepository = tslib_1.__decorate([
    (0, common_1.Injectable)(),
    tslib_1.__param(0, (0, common_1.Inject)(prisma_service_1.PrismaService)),
    tslib_1.__metadata("design:paramtypes", [prisma_service_1.PrismaService])
], PostTargetRepository);
//# sourceMappingURL=posts.repository.js.map