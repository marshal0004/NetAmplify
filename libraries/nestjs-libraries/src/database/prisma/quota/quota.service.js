"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.QuotaService = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const prisma_service_1 = require("../prisma.service");
const config_1 = require("../../../platforms/config");
let QuotaService = class QuotaService {
    constructor(_prisma) {
        this._prisma = _prisma;
    }
    async wouldExceedBudget(platform, now = new Date()) {
        if (platform !== 'TWITTER')
            return false;
        const budget = (0, config_1.getXMonthlyPostBudget)();
        const yearMonth = (0, config_1.currentYearMonth)(now);
        const used = await this.getUsed(platform, yearMonth);
        return used >= budget;
    }
    async getUsed(platform, yearMonth = (0, config_1.currentYearMonth)()) {
        var _a;
        const record = await this._prisma.quotaUsage.findUnique({
            where: { platform_yearMonth: { platform, yearMonth } },
        });
        return (_a = record === null || record === void 0 ? void 0 : record.used) !== null && _a !== void 0 ? _a : 0;
    }
    async increment(platform, now = new Date()) {
        const yearMonth = (0, config_1.currentYearMonth)(now);
        await this._prisma.quotaUsage.upsert({
            where: { platform_yearMonth: { platform, yearMonth } },
            create: { platform, yearMonth, used: 1 },
            update: { used: { increment: 1 } },
        });
    }
    async getRemaining(platform, now = new Date()) {
        if (platform !== 'TWITTER')
            return Infinity;
        const budget = (0, config_1.getXMonthlyPostBudget)();
        const used = await this.getUsed(platform, (0, config_1.currentYearMonth)(now));
        return Math.max(0, budget - used);
    }
};
exports.QuotaService = QuotaService;
exports.QuotaService = QuotaService = tslib_1.__decorate([
    (0, common_1.Injectable)(),
    tslib_1.__param(0, (0, common_1.Inject)(prisma_service_1.PrismaService)),
    tslib_1.__metadata("design:paramtypes", [prisma_service_1.PrismaService])
], QuotaService);
//# sourceMappingURL=quota.service.js.map