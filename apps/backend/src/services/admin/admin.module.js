"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AdminModule = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const admin_controller_1 = require("./admin.controller");
const admin_service_1 = require("./admin.service");
const admin_guard_1 = require("./admin.guard");
const users_service_1 = require("../../../../../libraries/nestjs-libraries/src/database/prisma/users/users.service");
const users_repository_1 = require("../../../../../libraries/nestjs-libraries/src/database/prisma/users/users.repository");
let AdminModule = class AdminModule {
};
exports.AdminModule = AdminModule;
exports.AdminModule = AdminModule = tslib_1.__decorate([
    (0, common_1.Module)({
        imports: [],
        controllers: [admin_controller_1.AdminController],
        providers: [
            admin_service_1.AdminService,
            admin_guard_1.AdminGuard,
            users_service_1.UsersService,
            users_repository_1.UserRepository,
        ],
        exports: [admin_service_1.AdminService],
    })
], AdminModule);
//# sourceMappingURL=admin.module.js.map