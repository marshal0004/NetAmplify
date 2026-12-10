"use strict";
var S3StorageProvider_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.S3StorageProvider = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const client_s3_1 = require("@aws-sdk/client-s3");
const fs_1 = require("fs");
const path_1 = require("path");
const make_is_1 = require("../services/make.is");
const uploads_dir_1 = require("../services/uploads-dir");
const EXT_MIME = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.mp4': 'video/mp4',
};
let S3StorageProvider = S3StorageProvider_1 = class S3StorageProvider {
    constructor() {
        this.logger = new common_1.Logger(S3StorageProvider_1.name);
        const endpoint = process.env.S3_ENDPOINT;
        const region = process.env.S3_REGION || 'us-east-1';
        const accessKeyId = process.env.S3_ACCESS_KEY_ID;
        const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY;
        const bucket = process.env.S3_BUCKET;
        const publicUrl = (process.env.S3_PUBLIC_URL || '').replace(/\/+$/, '');
        const missing = [
            ['S3_ENDPOINT', endpoint],
            ['S3_ACCESS_KEY_ID', accessKeyId],
            ['S3_SECRET_ACCESS_KEY', secretAccessKey],
            ['S3_BUCKET', bucket],
            ['S3_PUBLIC_URL', publicUrl],
        ].filter(([, v]) => !v);
        if (missing.length) {
            throw new Error(`S3StorageProvider: missing env vars: ${missing
                .map(([k]) => k)
                .join(', ')}. Set STORAGE_PROVIDER=local or configure all S3_* vars.`);
        }
        this.client = new client_s3_1.S3Client({
            endpoint: endpoint,
            region,
            credentials: {
                accessKeyId: accessKeyId,
                secretAccessKey: secretAccessKey,
            },
            requestChecksumCalculation: 'WHEN_REQUIRED',
            responseChecksumValidation: 'WHEN_REQUIRED',
        });
        this.bucket = bucket;
        this.publicUrl = publicUrl;
    }
    isCloud() {
        return true;
    }
    async uploadFile(file, userId) {
        if (!file.path) {
            throw new Error('S3StorageProvider: multer file has no path — diskStorage must be used');
        }
        const body = (0, fs_1.readFileSync)(file.path);
        try {
            (0, fs_1.unlinkSync)(file.path);
        }
        catch (_a) {
        }
        const ext = (0, path_1.extname)(file.originalname).toLowerCase() || `.${file.mimetype.split('/')[1] || 'bin'}`;
        const key = `${userId}-${(0, make_is_1.makeId)(10)}${ext}`;
        try {
            await this.client.send(new client_s3_1.PutObjectCommand({
                Bucket: this.bucket,
                Key: key,
                Body: body,
                ContentType: file.mimetype,
            }));
        }
        catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            this.logger.error(`S3 PutObject failed for key ${key}: ${msg}`);
            throw new Error(`Failed to upload media to S3 storage: ${msg}`);
        }
        return {
            url: `${this.publicUrl}/${key}`,
            filename: key,
            size: file.size,
            mimeType: file.mimetype,
        };
    }
    async uploadBuffer(data, mimeType, ext) {
        const key = `igpad-${(0, make_is_1.makeId)(12)}${ext}`;
        try {
            await this.client.send(new client_s3_1.PutObjectCommand({
                Bucket: this.bucket,
                Key: key,
                Body: data,
                ContentType: mimeType,
            }));
        }
        catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            this.logger.error(`S3 PutObject(buffer) failed for key ${key}: ${msg}`);
            throw new Error(`Failed to upload media buffer to S3 storage: ${msg}`);
        }
        return {
            url: `${this.publicUrl}/${key}`,
            filename: key,
            size: data.length,
            mimeType,
        };
    }
    async listUserMedia(userId) {
        const items = [];
        let continuationToken;
        do {
            const resp = await this.client.send(new client_s3_1.ListObjectsV2Command({
                Bucket: this.bucket,
                Prefix: `${userId}-`,
                ContinuationToken: continuationToken,
                MaxKeys: 1000,
            }));
            for (const obj of resp.Contents || []) {
                const filename = obj.Key;
                const ext = (0, path_1.extname)(filename).toLowerCase();
                const mime = EXT_MIME[ext];
                if (!mime)
                    continue;
                items.push({
                    filename,
                    url: `${this.publicUrl}/${filename}`,
                    mimeType: mime,
                    size: obj.Size || 0,
                    isVideo: (0, uploads_dir_1.isVideoMedia)(filename),
                    uploadedAt: (obj.LastModified || new Date()).toISOString(),
                });
            }
            continuationToken = resp.IsTruncated
                ? resp.NextContinuationToken
                : undefined;
        } while (continuationToken);
        items.sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
        return items;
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
        await this.client.send(new client_s3_1.DeleteObjectCommand({ Bucket: this.bucket, Key: filename }));
    }
};
exports.S3StorageProvider = S3StorageProvider;
exports.S3StorageProvider = S3StorageProvider = S3StorageProvider_1 = tslib_1.__decorate([
    (0, common_1.Injectable)(),
    tslib_1.__metadata("design:paramtypes", [])
], S3StorageProvider);
//# sourceMappingURL=s3-storage.provider.js.map