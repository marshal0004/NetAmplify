"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.UserRepository = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const prisma_service_1 = require("../prisma.service");
let UserRepository = class UserRepository {
    constructor(_prisma) {
        this._prisma = _prisma;
    }
    async findByEmail(email) {
        return this._prisma.user.findUnique({ where: { email } });
    }
    async findById(id) {
        return this._prisma.user.findUnique({ where: { id } });
    }
    async createWithProfile(data) {
        return this._prisma.$transaction(async (tx) => {
            const user = await tx.user.create({
                data: {
                    email: data.email,
                    passwordHash: data.passwordHash,
                    name: data.name,
                    profile: data.profile
                        ? { create: data.profile }
                        : { create: {} },
                },
            });
            return user;
        });
    }
    async updatePasswordHash(userId, passwordHash) {
        await this._prisma.user.update({
            where: { id: userId },
            data: { passwordHash },
        });
    }
    async listAll() {
        return this._prisma.user.findMany({
            select: {
                id: true,
                email: true,
                name: true,
                role: true,
                createdAt: true,
            },
            orderBy: { createdAt: 'desc' },
        });
    }
    async hardDelete(userId) {
        await this._prisma.user.delete({ where: { id: userId } });
    }
    async updateTimezone(userId, timezoneName) {
        await this._prisma.user.update({
            where: { id: userId },
            data: { timezoneName },
            select: { id: true },
        });
    }
    async updateEmailNotifications(userId, prefs) {
        await this._prisma.user.update({
            where: { id: userId },
            data: prefs,
            select: { id: true },
        });
    }
    static stripPasswordHash(user) {
        const { passwordHash: _omit } = user, safe = tslib_1.__rest(user, ["passwordHash"]);
        return safe;
    }
};
exports.UserRepository = UserRepository;
exports.UserRepository = UserRepository = tslib_1.__decorate([
    (0, common_1.Injectable)(),
    tslib_1.__param(0, (0, common_1.Inject)(prisma_service_1.PrismaService)),
    tslib_1.__metadata("design:paramtypes", [prisma_service_1.PrismaService])
], UserRepository);
//# sourceMappingURL=users.repository.js.map