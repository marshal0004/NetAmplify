"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AppModule = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const database_module_1 = require("../../../libraries/nestjs-libraries/src/database/prisma/database.module");
const api_module_1 = require("./api/api.module");
const core_1 = require("@nestjs/core");
const throttler_provider_1 = require("../../../libraries/nestjs-libraries/src/throttler/throttler.provider");
const throttler_1 = require("@nestjs/throttler");
const throttler_storage_redis_1 = require("@nest-lab/throttler-storage-redis");
const redis_service_1 = require("../../../libraries/nestjs-libraries/src/redis/redis.service");
let AppModule = class AppModule {
};
exports.AppModule = AppModule;
exports.AppModule = AppModule = tslib_1.__decorate([
    (0, common_1.Global)(),
    (0, common_1.Module)({
        imports: [
            database_module_1.DatabaseModule,
            api_module_1.ApiModule,
            throttler_1.ThrottlerModule.forRoot({
                throttlers: [
                    {
                        ttl: 3600000,
                        limit: process.env.API_LIMIT ? Number(process.env.API_LIMIT) : 90,
                    },
                ],
                storage: new throttler_storage_redis_1.ThrottlerStorageRedisService(redis_service_1.ioRedis),
            }),
        ],
        controllers: [],
        providers: [
            {
                provide: core_1.APP_GUARD,
                useClass: throttler_provider_1.ThrottlerBehindProxyGuard,
            },
        ],
        exports: [
            database_module_1.DatabaseModule,
            api_module_1.ApiModule,
            throttler_1.ThrottlerModule,
        ],
    })
], AppModule);
//# sourceMappingURL=app.module.js.map