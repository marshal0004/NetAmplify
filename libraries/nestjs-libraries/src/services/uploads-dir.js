"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.UPLOADS_DIR = void 0;
exports.isVideoMedia = isVideoMedia;
exports.resolveLocalUploadPath = resolveLocalUploadPath;
exports.readLocalUploadFile = readLocalUploadFile;
exports.resolvePublicMediaUrl = resolvePublicMediaUrl;
exports.ensurePublicMediaUrl = ensurePublicMediaUrl;
const path_1 = require("path");
const fs_1 = require("fs");
const adapter_interface_1 = require("../platforms/adapter.interface");
exports.UPLOADS_DIR = (0, path_1.resolve)(process.env.UPLOAD_DIRECTORY || (0, path_1.join)(process.cwd(), 'public', 'uploads'));
const VIDEO_RE = /\.(mp4|webm|mov|m4v|ogg)$/i;
function isVideoMedia(url) {
    if (!url)
        return false;
    const clean = url.split(/[?#]/)[0];
    return VIDEO_RE.test(clean);
}
function resolveLocalUploadPath(url) {
    if (!url)
        return null;
    if (url.startsWith('/')) {
        const match = url.split(/[?#]/)[0].match(/^\/uploads\/(.+)$/);
        if (!match)
            return null;
        const filename = match[1];
        if (filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
            return null;
        }
        return (0, path_1.join)(exports.UPLOADS_DIR, filename);
    }
    try {
        const parsed = new URL(url);
        const match = parsed.pathname.match(/^\/uploads\/(.+)$/);
        if (!match)
            return null;
        const filename = match[1];
        if (filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
            return null;
        }
        return (0, path_1.join)(exports.UPLOADS_DIR, filename);
    }
    catch (_a) {
        return null;
    }
}
function readLocalUploadFile(url) {
    const localPath = resolveLocalUploadPath(url);
    if (!localPath || !(0, fs_1.existsSync)(localPath))
        return null;
    const { readFileSync } = require('fs');
    return readFileSync(localPath);
}
function resolvePublicMediaUrl(url) {
    if (!url)
        return null;
    if (url.startsWith('http://') || url.startsWith('https://')) {
        return url;
    }
    const publicAppUrl = process.env.PUBLIC_APP_URL;
    if (!publicAppUrl)
        return null;
    try {
        return new URL(url, publicAppUrl).toString();
    }
    catch (_a) {
        return null;
    }
}
async function ensurePublicMediaUrl(url) {
    if (!url)
        throw new adapter_interface_1.PublishError('VALIDATION', 'No media URL provided.');
    if (url.startsWith('https://') &&
        !url.includes('localhost') &&
        !url.includes('127.0.0.1') &&
        !url.includes('ngrok-free')) {
        return url;
    }
    if (url.startsWith('/')) {
        const resolved = resolvePublicMediaUrl(url);
        if (resolved &&
            resolved.startsWith('https://') &&
            !resolved.includes('localhost') &&
            !resolved.includes('127.0.0.1') &&
            !resolved.includes('ngrok-free')) {
            return resolved;
        }
        throw new adapter_interface_1.PublishError('VALIDATION', `Media URL "${url}" is a relative /uploads path but PUBLIC_APP_URL is not set or is not a public HTTPS origin. ` +
            `Set STORAGE_PROVIDER=s3 (Backblaze B2 free tier) so uploads are public HTTPS, OR set PUBLIC_APP_URL to a public HTTPS tunnel/domain.`);
    }
    throw new adapter_interface_1.PublishError('VALIDATION', `Media URL "${url}" is not publicly reachable. Meta's servers must be able to fetch it over HTTPS. ` +
        `Set STORAGE_PROVIDER=s3 (Backblaze B2 free tier) so uploads are public HTTPS, OR set PUBLIC_APP_URL to a public HTTPS tunnel/domain.`);
}
//# sourceMappingURL=uploads-dir.js.map