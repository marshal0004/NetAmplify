"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PostCardsModule = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const postcards_controller_1 = require("./postcards.controller");
const postcards_service_1 = require("../../../../../libraries/nestjs-libraries/src/database/prisma/postcards/postcards.service");
const postcards_repository_1 = require("../../../../../libraries/nestjs-libraries/src/database/prisma/postcards/postcards.repository");
const ai_module_1 = require("../../../../../libraries/nestjs-libraries/src/ai/ai.module");
const jwt_auth_guard_1 = require("../auth/guards/jwt-auth.guard");
let PostCardsModule = class PostCardsModule {
};
exports.PostCardsModule = PostCardsModule;
exports.PostCardsModule = PostCardsModule = tslib_1.__decorate([
    (0, common_1.Module)({
        imports: [ai_module_1.AiModule],
        controllers: [postcards_controller_1.PostCardController],
        providers: [
            postcards_service_1.PostCardService,
            postcards_repository_1.PostCardRepository,
            jwt_auth_guard_1.JwtAuthGuard,
        ],
        exports: [postcards_service_1.PostCardService, postcards_repository_1.PostCardRepository],
    })
], PostCardsModule);
//# sourceMappingURL=postcards.module.js.map