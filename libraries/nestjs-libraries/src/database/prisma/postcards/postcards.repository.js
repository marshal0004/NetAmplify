"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PostCardRepository = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const prisma_service_1 = require("../prisma.service");
let PostCardRepository = class PostCardRepository {
    constructor(_prisma) {
        this._prisma = _prisma;
    }
    async listByUser(userId, page = 1, pageSize = 12) {
        const skip = (page - 1) * pageSize;
        const [items, total] = await Promise.all([
            this._prisma.postCard.findMany({
                where: { userId },
                orderBy: { createdAt: 'desc' },
                skip,
                take: pageSize,
            }),
            this._prisma.postCard.count({ where: { userId } }),
        ]);
        return { items, total, page, pageSize };
    }
    async findById(userId, id) {
        return this._prisma.postCard.findFirst({
            where: { id, userId },
        });
    }
    async create(userId, data) {
        return this._prisma.postCard.create({
            data: Object.assign({ userId }, data),
        });
    }
    async update(userId, id, data) {
        const existing = await this.findById(userId, id);
        if (!existing)
            return null;
        return this._prisma.postCard.update({
            where: { id },
            data,
        });
    }
    async delete(userId, id) {
        const existing = await this.findById(userId, id);
        if (!existing)
            return false;
        await this._prisma.postCard.delete({ where: { id } });
        return true;
    }
};
exports.PostCardRepository = PostCardRepository;
exports.PostCardRepository = PostCardRepository = tslib_1.__decorate([
    (0, common_1.Injectable)(),
    tslib_1.__param(0, (0, common_1.Inject)(prisma_service_1.PrismaService)),
    tslib_1.__metadata("design:paramtypes", [prisma_service_1.PrismaService])
], PostCardRepository);
//# sourceMappingURL=postcards.repository.js.map