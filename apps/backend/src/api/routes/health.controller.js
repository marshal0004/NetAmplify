"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.HealthController = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const prisma_service_1 = require("../../../../../libraries/nestjs-libraries/src/database/prisma/prisma.service");
const redis_service_1 = require("../../../../../libraries/nestjs-libraries/src/redis/redis.service");
let HealthController = class HealthController {
    constructor(_prisma) {
        this._prisma = _prisma;
    }
    async check() {
        const ts = Date.now();
        let db = 'down';
        let redis = 'down';
        try {
            await this._prisma.$queryRaw `SELECT 1`;
            db = 'up';
        }
        catch (e) {
            console.error('Health check: DB error', e);
        }
        try {
            const pong = await redis_service_1.ioRedis.ping();
            redis = pong === 'PONG' ? 'up' : 'down';
        }
        catch (e) {
            console.error('Health check: Redis error', e);
        }
        const body = { db, redis, ts };
        return body;
    }
};
exports.HealthController = HealthController;
tslib_1.__decorate([
    (0, common_1.Get)(),
    (0, common_1.HttpCode)(200),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", []),
    tslib_1.__metadata("design:returntype", Promise)
], HealthController.prototype, "check", null);
exports.HealthController = HealthController = tslib_1.__decorate([
    (0, common_1.Controller)('api/health'),
    tslib_1.__param(0, (0, common_1.Inject)(prisma_service_1.PrismaService)),
    tslib_1.__metadata("design:paramtypes", [prisma_service_1.PrismaService])
], HealthController);
//# sourceMappingURL=health.controller.js.map