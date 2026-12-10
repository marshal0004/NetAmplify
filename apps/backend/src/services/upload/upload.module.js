"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.UploadModule = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const upload_controller_1 = require("./upload.controller");
const platforms_controller_1 = require("./platforms.controller");
const media_controller_1 = require("./media.controller");
const jwt_auth_guard_1 = require("../auth/guards/jwt-auth.guard");
const platforms_module_1 = require("../../../../../libraries/nestjs-libraries/src/platforms/platforms.module");
const storage_module_1 = require("../../../../../libraries/nestjs-libraries/src/upload/storage.module");
let UploadModule = class UploadModule {
};
exports.UploadModule = UploadModule;
exports.UploadModule = UploadModule = tslib_1.__decorate([
    (0, common_1.Module)({
        imports: [platforms_module_1.PlatformsModule, storage_module_1.StorageModule],
        controllers: [upload_controller_1.UploadController, platforms_controller_1.PlatformsController, media_controller_1.MediaController],
        providers: [jwt_auth_guard_1.JwtAuthGuard],
    })
], UploadModule);
//# sourceMappingURL=upload.module.js.map