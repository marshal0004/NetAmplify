"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AdminController = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const admin_service_1 = require("./admin.service");
const admin_guard_1 = require("./admin.guard");
const error_mapper_1 = require("../../../../../libraries/nestjs-libraries/src/services/error.mapper");
let AdminController = class AdminController {
    constructor(_admin) {
        this._admin = _admin;
    }
    async listUsers() {
        try {
            return await this._admin.listUsers();
        }
        catch (e) {
            throw (0, error_mapper_1.errorMapper)(e);
        }
    }
};
exports.AdminController = AdminController;
tslib_1.__decorate([
    (0, common_1.Get)('users'),
    (0, common_1.HttpCode)(200),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", []),
    tslib_1.__metadata("design:returntype", Promise)
], AdminController.prototype, "listUsers", null);
exports.AdminController = AdminController = tslib_1.__decorate([
    (0, common_1.Controller)('api/admin'),
    (0, common_1.UseGuards)(admin_guard_1.AdminGuard),
    tslib_1.__param(0, (0, common_1.Inject)(admin_service_1.AdminService)),
    tslib_1.__metadata("design:paramtypes", [admin_service_1.AdminService])
], AdminController);
//# sourceMappingURL=admin.controller.js.map