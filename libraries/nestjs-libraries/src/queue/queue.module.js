"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.QueueModule = void 0;
const tslib_1 = require("tslib");
const database_module_1 = require("../database/prisma/database.module");
const common_1 = require("@nestjs/common");
const bullmq_1 = require("@nestjs/bullmq");
const redis_service_1 = require("../redis/redis.service");
const queue_worker_1 = require("./queue.worker");
const platforms_module_1 = require("../platforms/platforms.module");
const token_vault_1 = require("../services/vault/token-vault");
const posts_repository_1 = require("../database/prisma/posts/posts.repository");
const postcards_repository_1 = require("../database/prisma/postcards/postcards.repository");
const connections_repository_1 = require("../database/prisma/connections/connections.repository");
const quota_service_1 = require("../database/prisma/quota/quota.service");
const audit_service_1 = require("../database/prisma/audit/audit.service");
const notifications_repository_1 = require("../database/prisma/notifications/notifications.repository");
const notifications_service_1 = require("../database/prisma/notifications/notifications.service");
const users_repository_1 = require("../database/prisma/users/users.repository");
const email_service_1 = require("../services/email.service");
const analytics_service_1 = require("../platforms/analytics/analytics.service");
let QueueModule = class QueueModule {
};
exports.QueueModule = QueueModule;
exports.QueueModule = QueueModule = tslib_1.__decorate([
    (0, common_1.Global)(),
    (0, common_1.Module)({
        imports: [
            database_module_1.DatabaseModule,
            platforms_module_1.PlatformsModule,
            bullmq_1.BullModule.forRootAsync({
                useFactory: () => ({
                    connection: redis_service_1.ioRedis,
                    defaultJobOptions: {
                        attempts: 3,
                        backoff: { type: 'exponential', delay: 10000 },
                        removeOnComplete: { count: 1000 },
                        removeOnFail: { count: 5000 },
                    },
                }),
            }),
            bullmq_1.BullModule.registerQueue({ name: 'publish' }),
        ],
        providers: [
            queue_worker_1.PublishWorker,
            token_vault_1.TokenVault,
            posts_repository_1.PostTargetRepository,
            postcards_repository_1.PostCardRepository,
            connections_repository_1.ConnectionRepository,
            quota_service_1.QuotaService,
            audit_service_1.AuditLogService,
            notifications_repository_1.NotificationsRepository,
            notifications_service_1.NotificationsService,
            users_repository_1.UserRepository,
            email_service_1.EmailService,
            analytics_service_1.AnalyticsService,
        ],
        exports: [bullmq_1.BullModule, token_vault_1.TokenVault, notifications_service_1.NotificationsService, analytics_service_1.AnalyticsService],
    })
], QueueModule);
//# sourceMappingURL=queue.module.js.map