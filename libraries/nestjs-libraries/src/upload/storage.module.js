"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.StorageModule = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const storage_interface_1 = require("./storage.interface");
const local_storage_provider_1 = require("./local-storage.provider");
const s3_storage_provider_1 = require("./s3-storage.provider");
function resolveProvider() {
    const kind = (process.env.STORAGE_PROVIDER || 'local').toLowerCase();
    if (kind === 's3' || kind === 'cloudflare') {
        return new s3_storage_provider_1.S3StorageProvider();
    }
    return new local_storage_provider_1.LocalStorageProvider();
}
let StorageModule = class StorageModule {
};
exports.StorageModule = StorageModule;
exports.StorageModule = StorageModule = tslib_1.__decorate([
    (0, common_1.Module)({
        providers: [
            {
                provide: storage_interface_1.STORAGE_PROVIDER,
                useFactory: resolveProvider,
            },
            {
                provide: 'IStorageProvider',
                useFactory: resolveProvider,
            },
        ],
        exports: [storage_interface_1.STORAGE_PROVIDER, 'IStorageProvider'],
    })
], StorageModule);
//# sourceMappingURL=storage.module.js.map