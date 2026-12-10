"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.UploadController = exports.uploadLimits = exports.uploadStorage = exports.MAX_FILE_SIZE = exports.ALLOWED_EXTENSIONS = void 0;
exports.uploadStorageDestination = uploadStorageDestination;
exports.uploadStorageFilename = uploadStorageFilename;
exports.uploadFileFilter = uploadFileFilter;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const platform_express_1 = require("@nestjs/platform-express");
const multer_1 = require("multer");
const fs_1 = require("fs");
const path_1 = require("path");
const crypto_1 = require("crypto");
const jwt_auth_guard_1 = require("../auth/guards/jwt-auth.guard");
const uploads_dir_1 = require("../../../../../libraries/nestjs-libraries/src/services/uploads-dir");
const storage_interface_1 = require("../../../../../libraries/nestjs-libraries/src/upload/storage.interface");
exports.ALLOWED_EXTENSIONS = [
    '.jpg',
    '.jpeg',
    '.png',
    '.gif',
    '.webp',
    '.mp4',
];
exports.MAX_FILE_SIZE = parseInt(process.env.MAX_UPLOAD_SIZE_MB || '50', 10) * 1024 * 1024;
function getUserId(req) {
    const user = req.user;
    if (!(user === null || user === void 0 ? void 0 : user.id)) {
        throw new common_1.BadRequestException('Authentication required');
    }
    return user.id;
}
function uploadStorageDestination(_req, _file, cb) {
    if (!(0, fs_1.existsSync)(uploads_dir_1.UPLOADS_DIR)) {
        (0, fs_1.mkdirSync)(uploads_dir_1.UPLOADS_DIR, { recursive: true });
    }
    cb(null, uploads_dir_1.UPLOADS_DIR);
}
function uploadStorageFilename(req, file, cb) {
    const userId = getUserId(req);
    const ext = (0, path_1.extname)(file.originalname).toLowerCase();
    const randomHex = (0, crypto_1.randomBytes)(8).toString('hex');
    cb(null, `${userId}-${randomHex}${ext}`);
}
exports.uploadStorage = (0, multer_1.diskStorage)({
    destination: uploadStorageDestination,
    filename: uploadStorageFilename,
});
function uploadFileFilter(_req, file, cb) {
    const ext = (0, path_1.extname)(file.originalname).toLowerCase();
    if (!exports.ALLOWED_EXTENSIONS.includes(ext)) {
        return cb(new common_1.BadRequestException(`File type "${ext}" not allowed. Supported: ${exports.ALLOWED_EXTENSIONS.join(', ')}`), false);
    }
    cb(null, true);
}
exports.uploadLimits = {
    fileSize: exports.MAX_FILE_SIZE,
};
let UploadController = class UploadController {
    constructor(storage) {
        this.storage = storage;
    }
    async upload(file, req) {
        if (!file) {
            throw new common_1.BadRequestException('No file found in upload. Use field name "file".');
        }
        if (file.size > exports.MAX_FILE_SIZE) {
            try {
                (0, fs_1.unlinkSync)(file.path);
            }
            catch (_a) {
            }
            throw new common_1.PayloadTooLargeException(`File too large. Max size: ${exports.MAX_FILE_SIZE / 1024 / 1024}MB`);
        }
        const userId = getUserId(req);
        const stored = await this.storage.uploadFile(file, userId);
        return {
            url: stored.url,
            filename: stored.filename,
            size: stored.size,
            mimeType: stored.mimeType,
        };
    }
};
exports.UploadController = UploadController;
tslib_1.__decorate([
    (0, common_1.Post)(),
    (0, common_1.HttpCode)(200),
    (0, common_1.UseInterceptors)((0, platform_express_1.FileInterceptor)('file', {
        storage: exports.uploadStorage,
        fileFilter: uploadFileFilter,
        limits: exports.uploadLimits,
    })),
    tslib_1.__param(0, (0, common_1.UploadedFile)()),
    tslib_1.__param(1, (0, common_1.Req)()),
    tslib_1.__metadata("design:type", Function),
    tslib_1.__metadata("design:paramtypes", [Object, Object]),
    tslib_1.__metadata("design:returntype", Promise)
], UploadController.prototype, "upload", null);
exports.UploadController = UploadController = tslib_1.__decorate([
    (0, common_1.Controller)('api/upload'),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    tslib_1.__param(0, (0, common_1.Inject)(storage_interface_1.STORAGE_PROVIDER)),
    tslib_1.__metadata("design:paramtypes", [Object])
], UploadController);
//# sourceMappingURL=upload.controller.js.map