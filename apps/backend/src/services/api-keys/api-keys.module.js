"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ApiKeysModule = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const api_keys_controller_1 = require("./api-keys.controller");
const public_api_controller_1 = require("./public-api.controller");
const api_key_guard_1 = require("./api-key.guard");
const api_keys_repository_1 = require("../../../../../libraries/nestjs-libraries/src/database/prisma/api-keys/api-keys.repository");
const publish_module_1 = require("../publish/publish.module");
const postcards_module_1 = require("../postcards/postcards.module");
const connections_module_1 = require("../connections/connections.module");
const ai_module_1 = require("../../../../../libraries/nestjs-libraries/src/ai/ai.module");
const storage_module_1 = require("../../../../../libraries/nestjs-libraries/src/upload/storage.module");
const jwt_auth_guard_1 = require("../auth/guards/jwt-auth.guard");
let ApiKeysModule = class ApiKeysModule {
};
exports.ApiKeysModule = ApiKeysModule;
exports.ApiKeysModule = ApiKeysModule = tslib_1.__decorate([
    (0, common_1.Module)({
        imports: [publish_module_1.PublishModule, postcards_module_1.PostCardsModule, connections_module_1.ConnectionsModule, ai_module_1.AiModule, storage_module_1.StorageModule],
        controllers: [api_keys_controller_1.ApiKeysController, public_api_controller_1.PublicApiController],
        providers: [api_keys_repository_1.ApiKeysRepository, api_key_guard_1.ApiKeyAuthGuard, jwt_auth_guard_1.JwtAuthGuard],
        exports: [api_keys_repository_1.ApiKeysRepository],
    })
], ApiKeysModule);
//# sourceMappingURL=api-keys.module.js.map