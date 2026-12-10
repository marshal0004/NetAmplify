"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ConnectionRepository = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const prisma_service_1 = require("../prisma.service");
let ConnectionRepository = class ConnectionRepository {
    constructor(_prisma) {
        this._prisma = _prisma;
    }
    async listByUser(userId) {
        const conns = await this._prisma.connection.findMany({
            where: { userId },
            select: {
                id: true,
                userId: true,
                platform: true,
                type: true,
                platformAccountId: true,
                platformUsername: true,
                scopes: true,
                status: true,
                lastUsedAt: true,
                lastValidatedAt: true,
                createdAt: true,
                updatedAt: true,
            },
        });
        return conns.map((c) => (Object.assign(Object.assign({}, c), { credentialsCipher: undefined })));
    }
    async findByPlatform(userId, platform) {
        return this._prisma.connection.findUnique({
            where: { userId_platform: { userId, platform } },
        });
    }
    async upsert(data) {
        return this._prisma.connection.upsert({
            where: { userId_platform: { userId: data.userId, platform: data.platform } },
            create: {
                userId: data.userId,
                platform: data.platform,
                type: data.type,
                platformAccountId: data.platformAccountId,
                platformUsername: data.platformUsername,
                credentialsCipher: data.credentialsCipher,
                scopes: data.scopes,
            },
            update: {
                type: data.type,
                platformAccountId: data.platformAccountId,
                platformUsername: data.platformUsername,
                credentialsCipher: data.credentialsCipher,
                scopes: data.scopes,
                status: 'ACTIVE',
                lastValidatedAt: new Date(),
            },
        });
    }
    async deleteByPlatform(userId, platform) {
        await this._prisma.connection.deleteMany({
            where: { userId, platform },
        });
    }
    async markRevoked(userId, platform) {
        await this._prisma.connection.update({
            where: { userId_platform: { userId, platform } },
            data: { status: 'REVOKED' },
        });
    }
    async touchUsed(userId, platform) {
        await this._prisma.connection.update({
            where: { userId_platform: { userId, platform } },
            data: { lastUsedAt: new Date() },
        });
    }
    async updateCredentials(userId, platform, credentialsCipher) {
        await this._prisma.connection.update({
            where: { userId_platform: { userId, platform } },
            data: {
                credentialsCipher,
                lastValidatedAt: new Date(),
            },
        });
    }
};
exports.ConnectionRepository = ConnectionRepository;
exports.ConnectionRepository = ConnectionRepository = tslib_1.__decorate([
    (0, common_1.Injectable)(),
    tslib_1.__param(0, (0, common_1.Inject)(prisma_service_1.PrismaService)),
    tslib_1.__metadata("design:paramtypes", [prisma_service_1.PrismaService])
], ConnectionRepository);
//# sourceMappingURL=connections.repository.js.map