"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PlatformsController = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const config_1 = require("../../../../../libraries/nestjs-libraries/src/platforms/config");
const registry_1 = require("../../../../../libraries/nestjs-libraries/src/platforms/registry");
const jwt_auth_guard_1 = require("../auth/guards/jwt-auth.guard");
let PlatformsController = class PlatformsController {
    constructor(_adapters) {
        this._adapters = _adapters;
    }
    async list() {
        return this._adapters
            .all()
            .map((adapter) => config_1.PLATFORM_CONFIG[adapter.platform])
            .filter((cfg) => Boolean(cfg));
    }
};
exports.PlatformsController = PlatformsController;
tslib_1.__decorate([
    (0, common_1.Get)(),
    (0, common_1.HttpCode)(200),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", []),
    tslib_1.__metadata("design:returntype", Promise)
], PlatformsController.prototype, "list", null);
exports.PlatformsController = PlatformsController = tslib_1.__decorate([
    (0, common_1.Controller)('api/platforms'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    tslib_1.__param(0, (0, common_1.Inject)(registry_1.AdapterRegistry)),
    tslib_1.__metadata("design:paramtypes", [registry_1.AdapterRegistry])
], PlatformsController);
//# sourceMappingURL=platforms.controller.js.map