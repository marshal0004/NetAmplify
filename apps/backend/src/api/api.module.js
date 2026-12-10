"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ApiModule = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const root_controller_1 = require("./routes/root.controller");
const health_controller_1 = require("./routes/health.controller");
const integration_manager_1 = require("../../../../libraries/nestjs-libraries/src/integrations/integration.manager");
const auth_module_1 = require("../services/auth/auth.module");
const connections_module_1 = require("../services/connections/connections.module");
const postcards_module_1 = require("../services/postcards/postcards.module");
const publish_module_1 = require("../services/publish/publish.module");
const tags_module_1 = require("../services/tags/tags.module");
const admin_module_1 = require("../services/admin/admin.module");
const queue_module_1 = require("../../../../libraries/nestjs-libraries/src/queue/queue.module");
const upload_module_1 = require("../services/upload/upload.module");
const api_keys_module_1 = require("../services/api-keys/api-keys.module");
let ApiModule = class ApiModule {
};
exports.ApiModule = ApiModule;
exports.ApiModule = ApiModule = tslib_1.__decorate([
    (0, common_1.Module)({
        imports: [
            auth_module_1.AuthModule,
            connections_module_1.ConnectionsModule,
            postcards_module_1.PostCardsModule,
            publish_module_1.PublishModule,
            tags_module_1.TagsModule,
            admin_module_1.AdminModule,
            queue_module_1.QueueModule,
            upload_module_1.UploadModule,
            api_keys_module_1.ApiKeysModule,
        ],
        controllers: [root_controller_1.RootController, health_controller_1.HealthController],
        providers: [integration_manager_1.IntegrationManager],
        exports: [
            integration_manager_1.IntegrationManager,
            auth_module_1.AuthModule,
            connections_module_1.ConnectionsModule,
            postcards_module_1.PostCardsModule,
            publish_module_1.PublishModule,
            tags_module_1.TagsModule,
            admin_module_1.AdminModule,
        ],
    })
], ApiModule);
//# sourceMappingURL=api.module.js.map