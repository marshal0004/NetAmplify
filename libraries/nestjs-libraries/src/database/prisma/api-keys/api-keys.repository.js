"use strict";
var ApiKeysRepository_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.ApiKeysRepository = exports.API_KEY_PREFIX = void 0;
exports.sha256Hex = sha256Hex;
exports.randomToken = randomToken;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const crypto_1 = require("crypto");
const prisma_service_1 = require("../prisma.service");
exports.API_KEY_PREFIX = 'na_';
function sha256Hex(input) {
    return (0, crypto_1.createHash)('sha256').update(input).digest('hex');
}
function randomToken(bytes) {
    return (0, crypto_1.randomBytes)(bytes).toString('base64url');
}
let ApiKeysRepository = ApiKeysRepository_1 = class ApiKeysRepository {
    constructor(_prisma) {
        this._prisma = _prisma;
    }
    async createApiKey(userId, name) {
        const token = `${exports.API_KEY_PREFIX}${randomToken(24)}`;
        const row = await this._prisma.apiKey.create({
            data: {
                userId,
                name: name.slice(0, 100),
                prefix: token.slice(0, 7),
                hash: sha256Hex(token),
            },
            select: { id: true },
        });
        return { id: row.id, token };
    }
    async listByUser(userId) {
        const rows = await this._prisma.apiKey.findMany({
            where: { userId },
            orderBy: { createdAt: 'desc' },
        });
        return rows.map(ApiKeysRepository_1.toView);
    }
    async revoke(userId, keyId) {
        const existing = await this._prisma.apiKey.findFirst({
            where: { id: keyId, userId },
            select: { id: true },
        });
        if (!existing)
            return false;
        await this._prisma.apiKey.delete({ where: { id: keyId } });
        return true;
    }
    async findUserByToken(token) {
        const row = await this._prisma.apiKey.findUnique({
            where: { hash: sha256Hex(token) },
            select: { id: true, userId: true, lastUsedAt: true },
        });
        if (!row)
            return null;
        if (!row.lastUsedAt ||
            row.lastUsedAt.getTime() < Date.now() - 60000) {
            await this._prisma.apiKey
                .update({ where: { id: row.id }, data: { lastUsedAt: new Date() } })
                .catch(() => undefined);
        }
        return { userId: row.userId, keyId: row.id };
    }
    static toView(row) {
        var _a, _b;
        return {
            id: row.id,
            name: row.name,
            prefix: row.prefix,
            lastUsedAt: (_b = (_a = row.lastUsedAt) === null || _a === void 0 ? void 0 : _a.toISOString()) !== null && _b !== void 0 ? _b : null,
            createdAt: row.createdAt.toISOString(),
        };
    }
};
exports.ApiKeysRepository = ApiKeysRepository;
exports.ApiKeysRepository = ApiKeysRepository = ApiKeysRepository_1 = tslib_1.__decorate([
    (0, common_1.Injectable)(),
    tslib_1.__param(0, (0, common_1.Inject)(prisma_service_1.PrismaService)),
    tslib_1.__metadata("design:paramtypes", [prisma_service_1.PrismaService])
], ApiKeysRepository);
//# sourceMappingURL=api-keys.repository.js.map