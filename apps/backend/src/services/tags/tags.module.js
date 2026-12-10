"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TagsModule = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const tags_controller_1 = require("./tags.controller");
const tags_service_1 = require("./tags.service");
const tags_repository_1 = require("../../../../../libraries/nestjs-libraries/src/database/prisma/tags/tags.repository");
const postcards_repository_1 = require("../../../../../libraries/nestjs-libraries/src/database/prisma/postcards/postcards.repository");
const jwt_auth_guard_1 = require("../auth/guards/jwt-auth.guard");
let TagsModule = class TagsModule {
};
exports.TagsModule = TagsModule;
exports.TagsModule = TagsModule = tslib_1.__decorate([
    (0, common_1.Module)({
        imports: [],
        controllers: [tags_controller_1.TagsController],
        providers: [
            tags_service_1.TagsService,
            tags_repository_1.TagRepository,
            tags_repository_1.PostCardTagRepository,
            postcards_repository_1.PostCardRepository,
            jwt_auth_guard_1.JwtAuthGuard,
        ],
        exports: [tags_service_1.TagsService],
    })
], TagsModule);
//# sourceMappingURL=tags.module.js.map