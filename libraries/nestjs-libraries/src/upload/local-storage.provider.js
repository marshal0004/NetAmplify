"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LocalStorageProvider = void 0;
const tslib_1 = require("tslib");
const fs_1 = require("fs");
const path_1 = require("path");
const crypto_1 = require("crypto");
const common_1 = require("@nestjs/common");
const uploads_dir_1 = require("../services/uploads-dir");
const EXT_MIME = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.mp4': 'video/mp4',
};
let LocalStorageProvider = class LocalStorageProvider {
    isCloud() {
        return false;
    }
    async uploadFile(file, _userId) {
        return {
            url: `/uploads/${file.filename}`,
            filename: file.filename,
            size: file.size,
            mimeType: file.mimetype,
        };
    }
    async uploadBuffer(data, mimeType, ext) {
        const filename = `igpad-${(0, crypto_1.randomBytes)(12).toString('hex')}${ext}`;
        (0, fs_1.writeFileSync)((0, path_1.join)(uploads_dir_1.UPLOADS_DIR, filename), data);
        return {
            url: `/uploads/${filename}`,
            filename,
            size: data.length,
            mimeType,
        };
    }
    async listUserMedia(userId) {
        try {
            const entries = (0, fs_1.readdirSync)(uploads_dir_1.UPLOADS_DIR);
            const items = [];
            for (const filename of entries) {
                if (!filename.startsWith(`${userId}-`))
                    continue;
                const ext = (0, path_1.extname)(filename).toLowerCase();
                const mime = EXT_MIME[ext];
                if (!mime)
                    continue;
                const filePath = (0, path_1.join)(uploads_dir_1.UPLOADS_DIR, filename);
                const stat = (0, fs_1.statSync)(filePath);
                items.push({
                    filename,
                    url: `/uploads/${filename}`,
                    mimeType: mime,
                    size: stat.size,
                    isVideo: (0, uploads_dir_1.isVideoMedia)(filename),
                    uploadedAt: stat.mtime.toISOString(),
                });
            }
            items.sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
            return items;
        }
        catch (_a) {
            return [];
        }
    }
    async deleteUserFile(userId, filename) {
        if (!filename ||
            filename.includes('/') ||
            filename.includes('\\') ||
            filename.includes('..')) {
            throw new Error('Invalid filename');
        }
        if (!filename.startsWith(`${userId}-`)) {
            throw new Error('Not found');
        }
        const filePath = (0, path_1.join)(uploads_dir_1.UPLOADS_DIR, filename);
        if (!(0, fs_1.existsSync)(filePath)) {
            throw new Error('Not found');
        }
        (0, fs_1.unlinkSync)(filePath);
    }
};
exports.LocalStorageProvider = LocalStorageProvider;
exports.LocalStorageProvider = LocalStorageProvider = tslib_1.__decorate([
    (0, common_1.Injectable)()
], LocalStorageProvider);
//# sourceMappingURL=local-storage.provider.js.map