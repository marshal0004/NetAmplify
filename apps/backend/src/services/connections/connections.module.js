"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ConnectionsModule = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const jwt_1 = require("@nestjs/jwt");
const connections_controller_1 = require("./connections.controller");
const oauth_controller_1 = require("./oauth.controller");
const twitter_capture_service_1 = require("./twitter-capture.service");
const connections_service_1 = require("../../../../../libraries/nestjs-libraries/src/database/prisma/connections/connections.service");
const connections_repository_1 = require("../../../../../libraries/nestjs-libraries/src/database/prisma/connections/connections.repository");
const audit_service_1 = require("../../../../../libraries/nestjs-libraries/src/database/prisma/audit/audit.service");
const token_vault_1 = require("../../../../../libraries/nestjs-libraries/src/services/vault/token-vault");
const platforms_module_1 = require("../../../../../libraries/nestjs-libraries/src/platforms/platforms.module");
const jwt_auth_guard_1 = require("../auth/guards/jwt-auth.guard");
let ConnectionsModule = class ConnectionsModule {
};
exports.ConnectionsModule = ConnectionsModule;
exports.ConnectionsModule = ConnectionsModule = tslib_1.__decorate([
    (0, common_1.Module)({
        imports: [
            platforms_module_1.PlatformsModule,
            jwt_1.JwtModule.register({
                secret: process.env.JWT_SECRET || 'netamplify-dev-secret',
                signOptions: { expiresIn: '7d' },
            }),
        ],
        controllers: [connections_controller_1.ConnectionsController, oauth_controller_1.OAuthController],
        providers: [
            connections_service_1.ConnectionsService,
            connections_repository_1.ConnectionRepository,
            audit_service_1.AuditLogService,
            token_vault_1.TokenVault,
            jwt_auth_guard_1.JwtAuthGuard,
            twitter_capture_service_1.TwitterCaptureService,
        ],
        exports: [connections_service_1.ConnectionsService, token_vault_1.TokenVault, twitter_capture_service_1.TwitterCaptureService],
    })
], ConnectionsModule);
//# sourceMappingURL=connections.module.js.map