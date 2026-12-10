"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DatabaseModule = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const prisma_service_1 = require("./prisma.service");
const integration_manager_1 = require("../../integrations/integration.manager");
const email_service_1 = require("../../services/email.service");
let DatabaseModule = class DatabaseModule {
};
exports.DatabaseModule = DatabaseModule;
exports.DatabaseModule = DatabaseModule = tslib_1.__decorate([
    (0, common_1.Global)(),
    (0, common_1.Module)({
        imports: [],
        controllers: [],
        providers: [
            prisma_service_1.PrismaService,
            prisma_service_1.PrismaRepository,
            prisma_service_1.PrismaTransaction,
            integration_manager_1.IntegrationManager,
            email_service_1.EmailService,
        ],
        get exports() {
            return this.providers;
        },
    })
], DatabaseModule);
//# sourceMappingURL=database.module.js.map