"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const tslib_1 = require("tslib");
const vitest_1 = require("vitest");
const multer_1 = tslib_1.__importDefault(require("multer"));
const multer_2 = require("multer");
const stream_1 = require("stream");
const fs_1 = require("fs");
const path_1 = require("path");
const crypto_1 = require("crypto");
const upload_controller_1 = require("./upload.controller");
const uploads_dir_1 = require("../../../../../libraries/nestjs-libraries/src/services/uploads-dir");
function minimalPng() {
    return Buffer.from([
        137, 80, 78, 71, 13, 10, 26, 10,
        0, 0, 0, 13, 73, 72, 68, 82,
        0, 0, 0, 1, 0, 0, 0, 1,
        8, 2, 0, 0, 0,
        144, 119, 83, 222,
        0, 0, 0, 15, 73, 68, 65, 84,
        120, 156, 99, 248, 207, 192, 80, 0, 0, 0, 0, 1, 1, 0, 1,
        85, 251, 247, 173,
        0, 0, 0, 0, 73, 69, 78, 68,
        174, 66, 96, 130,
    ]);
}
const MINIMAL_PNG_SIZE = 72;
function minimalMp4() {
    const ftyp = Buffer.from([
        0, 0, 0, 12, 102, 116, 121, 112,
        105, 115, 111, 109,
    ]);
    const mdatPayload = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]);
    const mdatHeader = Buffer.from([
        0, 0, 0, 16, 109, 100, 97, 116,
    ]);
    return Buffer.concat([ftyp, mdatHeader, mdatPayload]);
}
function buildMultipartBody(filename, mimeType, fileBytes) {
    const boundary = `----NetAmplifyTestBoundary${(0, crypto_1.randomBytes)(4).toString('hex')}`;
    const header = Buffer.from(`--${boundary}\r\n` +
        `Content-Disposition: form-data; name="file"; filename="${filename}"\r\n` +
        `Content-Type: ${mimeType}\r\n\r\n`);
    const footer = Buffer.from(`\r\n--${boundary}--\r\n`);
    return { body: Buffer.concat([header, fileBytes, footer]), boundary };
}
function createMockReq(body, boundary, userId) {
    const stream = stream_1.Readable.from([body]);
    const req = Object.assign(stream, {
        headers: {
            'content-type': `multipart/form-data; boundary=${boundary}`,
            'content-length': String(body.length),
        },
        method: 'POST',
        url: '/api/upload',
        user: { id: userId },
        get: (name) => req.headers[name.toLowerCase()],
    });
    return req;
}
async function runMulter(storage, fileFilter, body, boundary, userId) {
    const instance = (0, multer_1.default)({ storage, fileFilter });
    const middleware = instance.single('file');
    const req = createMockReq(body, boundary, userId);
    const res = {};
    return new Promise((resolve) => {
        middleware(req, res, (err) => {
            resolve({
                file: req.file,
                error: err instanceof Error ? err : undefined,
            });
        });
    });
}
(0, vitest_1.describe)('upload byte preservation (multer) — the Instagram fix', () => {
    const testDir = (0, path_1.join)(uploads_dir_1.UPLOADS_DIR, '..upload-test-tmp');
    const testStorage = (0, multer_2.diskStorage)({
        destination: (_req, _file, cb) => {
            if (!(0, fs_1.existsSync)(testDir))
                (0, fs_1.mkdirSync)(testDir, { recursive: true });
            cb(null, testDir);
        },
        filename: (_req, file, cb) => {
            cb(null, `test-${(0, crypto_1.randomBytes)(4).toString('hex')}-${file.originalname}`);
        },
    });
    (0, vitest_1.beforeEach)(() => {
        if (!(0, fs_1.existsSync)(testDir))
            (0, fs_1.mkdirSync)(testDir, { recursive: true });
    });
    (0, vitest_1.afterEach)(() => {
        try {
            (0, fs_1.rmSync)(testDir, { recursive: true, force: true });
        }
        catch (_a) {
        }
    });
    (0, vitest_1.it)('preserves a PNG file byte-for-byte (regression: old parser stripped last 2 bytes → corrupt IEND CRC)', async () => {
        const original = minimalPng();
        (0, vitest_1.expect)(original.length).toBe(MINIMAL_PNG_SIZE);
        (0, vitest_1.expect)(original.slice(-4).toString('hex')).toBe('ae426082');
        const { body, boundary } = buildMultipartBody('test.png', 'image/png', original);
        const { file, error } = await runMulter(testStorage, undefined, body, boundary, 'testuser');
        (0, vitest_1.expect)(error).toBeUndefined();
        (0, vitest_1.expect)(file).toBeDefined();
        (0, vitest_1.expect)(file.size).toBe(original.length);
        const saved = (0, fs_1.readFileSync)(file.path);
        (0, vitest_1.expect)(saved.equals(original)).toBe(true);
        (0, vitest_1.expect)(saved.slice(-4).toString('hex')).toBe('ae426082');
    });
    (0, vitest_1.it)('preserves an MP4 file byte-for-byte (videos were also corrupted by the old parser)', async () => {
        const original = minimalMp4();
        const { body, boundary } = buildMultipartBody('clip.mp4', 'video/mp4', original);
        const { file, error } = await runMulter(testStorage, undefined, body, boundary, 'testuser');
        (0, vitest_1.expect)(error).toBeUndefined();
        (0, vitest_1.expect)(file).toBeDefined();
        (0, vitest_1.expect)(file.size).toBe(original.length);
        const saved = (0, fs_1.readFileSync)(file.path);
        (0, vitest_1.expect)(saved.equals(original)).toBe(true);
    });
    (0, vitest_1.it)('preserves a JPEG file byte-for-byte (images in general)', async () => {
        const original = Buffer.from([
            255, 216, 255, 224,
            0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0,
            255, 217,
        ]);
        const { body, boundary } = buildMultipartBody('photo.jpg', 'image/jpeg', original);
        const { file, error } = await runMulter(testStorage, undefined, body, boundary, 'testuser');
        (0, vitest_1.expect)(error).toBeUndefined();
        (0, vitest_1.expect)(file.size).toBe(original.length);
        const saved = (0, fs_1.readFileSync)(file.path);
        (0, vitest_1.expect)(saved.equals(original)).toBe(true);
    });
    (0, vitest_1.it)('preserves bytes for a large binary file with 0xFF and boundary-like sequences in the payload', async () => {
        const original = (0, crypto_1.randomBytes)(10240);
        const { body, boundary } = buildMultipartBody('blob.png', 'image/png', original);
        const { file, error } = await runMulter(testStorage, undefined, body, boundary, 'testuser');
        (0, vitest_1.expect)(error).toBeUndefined();
        (0, vitest_1.expect)(file.size).toBe(original.length);
        const saved = (0, fs_1.readFileSync)(file.path);
        (0, vitest_1.expect)(saved.equals(original)).toBe(true);
    });
});
(0, vitest_1.describe)('uploadFileFilter — extension validation', () => {
    const allowed = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.mp4'];
    (0, vitest_1.it)('accepts every allowed extension (case-insensitive)', () => {
        for (const ext of allowed) {
            const upper = ext.toUpperCase();
            let accepted = false;
            let err = null;
            (0, upload_controller_1.uploadFileFilter)({}, { originalname: `file${upper}` }, (e, a) => {
                err = e;
                accepted = a;
            });
            (0, vitest_1.expect)(err).toBeNull();
            (0, vitest_1.expect)(accepted).toBe(true);
        }
    });
    (0, vitest_1.it)('rejects unsupported extensions (.exe, .js, .html, .svg, .mov)', () => {
        for (const ext of ['.exe', '.js', '.html', '.svg', '.mov', '.bat', '']) {
            let err = null;
            let accepted = true;
            (0, upload_controller_1.uploadFileFilter)({}, { originalname: `malicious${ext}` }, (e, a) => {
                err = e;
                accepted = a;
            });
            (0, vitest_1.expect)(accepted).toBe(false);
            (0, vitest_1.expect)(err).toBeInstanceOf(Error);
            (0, vitest_1.expect)(err.message).toContain('not allowed');
        }
    });
    (0, vitest_1.it)('rejects a file with no extension', () => {
        let err = null;
        let accepted = true;
        (0, upload_controller_1.uploadFileFilter)({}, { originalname: 'noextension' }, (e, a) => {
            err = e;
            accepted = a;
        });
        (0, vitest_1.expect)(accepted).toBe(false);
        (0, vitest_1.expect)(err).toBeInstanceOf(Error);
    });
    (0, vitest_1.it)('ALLOWED_EXTENSIONS matches the MediaController EXT_MIME set', () => {
        (0, vitest_1.expect)(upload_controller_1.ALLOWED_EXTENSIONS.sort()).toEqual(['.gif', '.jpg', '.jpeg', '.mp4', '.png', '.webp'].sort());
    });
});
(0, vitest_1.describe)('uploadStorageFilename + uploadStorageDestination — config callbacks', () => {
    const testUserId = 'cmur_test_user_abc';
    (0, vitest_1.it)('generates a {userId}-{16hex}{ext} filename (matches MediaController owner-scope prefix)', () => {
        let savedFilename;
        (0, upload_controller_1.uploadStorageFilename)({ user: { id: testUserId } }, { originalname: 'Photo.PNG' }, (_err, name) => {
            savedFilename = name;
        });
        (0, vitest_1.expect)(savedFilename).toBeDefined();
        (0, vitest_1.expect)(savedFilename.startsWith(`${testUserId}-`)).toBe(true);
        (0, vitest_1.expect)(savedFilename.endsWith('.png')).toBe(true);
        const hex = savedFilename.slice(testUserId.length + 1, -4);
        (0, vitest_1.expect)(hex).toMatch(/^[0-9a-f]{16}$/);
    });
    (0, vitest_1.it)('lowercases the extension so MediaController EXT_MIME + isVideoMedia detect correctly', () => {
        for (const ext of ['.JPG', '.JPEG', '.PNG', '.MP4', '.WEBP']) {
            let name;
            (0, upload_controller_1.uploadStorageFilename)({ user: { id: 'u' } }, { originalname: `x${ext}` }, (_e, n) => {
                name = n;
            });
            (0, vitest_1.expect)(name.endsWith(ext.toLowerCase())).toBe(true);
        }
    });
    (0, vitest_1.it)('destination resolves to UPLOADS_DIR (the shared absolute path)', () => {
        let dest = null;
        (0, upload_controller_1.uploadStorageDestination)({}, {}, (_e, d) => {
            dest = d;
        });
        (0, vitest_1.expect)(dest).toBe(uploads_dir_1.UPLOADS_DIR);
    });
});
//# sourceMappingURL=upload.controller.test.js.map