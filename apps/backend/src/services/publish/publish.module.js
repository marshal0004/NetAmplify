"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PublishModule = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const publish_controller_1 = require("./publish.controller");
const publish_service_1 = require("./publish.service");
const playwright_publish_service_1 = require("./playwright-publish.service");
const notifications_controller_1 = require("../../api/routes/notifications.controller");
const analytics_controller_1 = require("../../api/routes/analytics.controller");
const posts_repository_1 = require("../../../../../libraries/nestjs-libraries/src/database/prisma/posts/posts.repository");
const postcards_repository_1 = require("../../../../../libraries/nestjs-libraries/src/database/prisma/postcards/postcards.repository");
const connections_repository_1 = require("../../../../../libraries/nestjs-libraries/src/database/prisma/connections/connections.repository");
const quota_service_1 = require("../../../../../libraries/nestjs-libraries/src/database/prisma/quota/quota.service");
const audit_service_1 = require("../../../../../libraries/nestjs-libraries/src/database/prisma/audit/audit.service");
const token_vault_1 = require("../../../../../libraries/nestjs-libraries/src/services/vault/token-vault");
const platforms_module_1 = require("../../../../../libraries/nestjs-libraries/src/platforms/platforms.module");
const queue_module_1 = require("../../../../../libraries/nestjs-libraries/src/queue/queue.module");
const connections_module_1 = require("../connections/connections.module");
const jwt_auth_guard_1 = require("../auth/guards/jwt-auth.guard");
let PublishModule = class PublishModule {
};
exports.PublishModule = PublishModule;
exports.PublishModule = PublishModule = tslib_1.__decorate([
    (0, common_1.Module)({
        imports: [platforms_module_1.PlatformsModule, queue_module_1.QueueModule, connections_module_1.ConnectionsModule],
        controllers: [publish_controller_1.PublishController, notifications_controller_1.NotificationsController, analytics_controller_1.AnalyticsController],
        providers: [
            publish_service_1.PublishService,
            playwright_publish_service_1.PlaywrightPublishService,
            posts_repository_1.PostRepository,
            posts_repository_1.PostTargetRepository,
            postcards_repository_1.PostCardRepository,
            connections_repository_1.ConnectionRepository,
            quota_service_1.QuotaService,
            audit_service_1.AuditLogService,
            token_vault_1.TokenVault,
            jwt_auth_guard_1.JwtAuthGuard,
        ],
        exports: [publish_service_1.PublishService],
    })
], PublishModule);
//# sourceMappingURL=publish.module.js.map