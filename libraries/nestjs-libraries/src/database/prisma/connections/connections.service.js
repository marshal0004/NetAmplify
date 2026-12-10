"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ConnectionsService = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const connections_repository_1 = require("./connections.repository");
const audit_service_1 = require("../audit/audit.service");
const token_vault_1 = require("../../../services/vault/token-vault");
const registry_1 = require("../../../platforms/registry");
const adapter_interface_1 = require("../../../platforms/adapter.interface");
const error_mapper_1 = require("../../../services/error.mapper");
const schemas_1 = require("../../../validation/schemas");
let ConnectionsService = class ConnectionsService {
    constructor(_repo, _audit, _vault, _adapters) {
        this._repo = _repo;
        this._audit = _audit;
        this._vault = _vault;
        this._adapters = _adapters;
    }
    async list(userId) {
        var _a, _b, _c, _d;
        const userConns = await this._repo.listByUser(userId);
        const allAdapters = this._adapters.all();
        const connByPlatform = new Map();
        for (const c of userConns) {
            connByPlatform.set(c.platform, c);
        }
        const views = [];
        for (const adapter of allAdapters) {
            const conn = connByPlatform.get(adapter.platform);
            const isConfigured = adapter.configured();
            const tier = isTierB(adapter.platform) ? 'B' : 'A';
            if (conn) {
                views.push({
                    id: conn.id,
                    platform: conn.platform,
                    type: conn.type,
                    platformUsername: conn.platformUsername,
                    platformAccountId: conn.platformAccountId,
                    status: conn.status,
                    scopes: conn.scopes,
                    lastUsedAt: (_b = (_a = conn.lastUsedAt) === null || _a === void 0 ? void 0 : _a.toISOString()) !== null && _b !== void 0 ? _b : null,
                    lastValidatedAt: (_d = (_c = conn.lastValidatedAt) === null || _c === void 0 ? void 0 : _c.toISOString()) !== null && _d !== void 0 ? _d : null,
                    configured: isConfigured,
                    tier,
                    connectedAt: conn.createdAt.toISOString(),
                });
            }
            else {
                views.push({
                    id: 'not-connected',
                    platform: adapter.platform,
                    type: adapter.kind === 'OAUTH' ? 'OAUTH' : 'API_KEY',
                    platformUsername: null,
                    platformAccountId: 'not-connected',
                    status: 'ACTIVE',
                    scopes: [],
                    lastUsedAt: null,
                    lastValidatedAt: null,
                    configured: isConfigured,
                    tier,
                    connectedAt: 'not-connected',
                });
            }
        }
        return views;
    }
    async saveOAuthConnection(params) {
        var _a, _b, _c, _d, _e;
        const adapter = this._adapters.requireConfigured(params.platform);
        if (adapter.kind !== 'OAUTH') {
            throw new error_mapper_1.ServiceError('VALIDATION_ERROR', `${params.platform} is not an OAuth platform — use saveSimpleConnection instead`);
        }
        const credentials = Object.assign({ accessToken: params.tokens.accessToken, refreshToken: params.tokens.refreshToken, expiresAt: params.tokens.expiresAt, scopes: (_a = params.tokens.scopes) !== null && _a !== void 0 ? _a : [] }, (params.identity.id ? { memberId: params.identity.id, userId: params.identity.id } : {}));
        const cipher = this._vault.encrypt(credentials);
        const conn = await this._repo.upsert({
            userId: params.userId,
            platform: params.platform,
            type: 'OAUTH',
            platformAccountId: params.identity.id,
            platformUsername: params.identity.username,
            credentialsCipher: cipher,
            scopes: (_b = params.tokens.scopes) !== null && _b !== void 0 ? _b : [],
        });
        await this._audit.log({
            userId: params.userId,
            action: 'CONNECT',
            platform: params.platform,
            ip: (_c = params.audit) === null || _c === void 0 ? void 0 : _c.ip,
            userAgent: (_d = params.audit) === null || _d === void 0 ? void 0 : _d.userAgent,
            metadata: { username: params.identity.username },
        });
        return { id: conn.id, platformUsername: (_e = conn.platformUsername) !== null && _e !== void 0 ? _e : '' };
    }
    async saveSimpleConnection(userId, platform, rawInput, audit = {}) {
        const adapter = this._adapters.get(platform);
        if (adapter.kind !== 'SIMPLE') {
            throw new error_mapper_1.ServiceError('VALIDATION_ERROR', `${platform} is not a SIMPLE-credential platform`);
        }
        if (!adapter.validateCredentials) {
            throw new error_mapper_1.ServiceError('INTERNAL', `${platform} adapter missing validateCredentials`);
        }
        let parsedInput;
        switch (platform) {
            case 'DEVTO':
                parsedInput = schemas_1.CONNECT_DEVTO_SCHEMA.parse(rawInput);
                break;
            case 'DISCORD':
                parsedInput = schemas_1.CONNECT_DISCORD_SCHEMA.parse(rawInput);
                break;
            case 'TELEGRAM':
                parsedInput = schemas_1.CONNECT_TELEGRAM_SCHEMA.parse(rawInput);
                break;
            case 'BLUESKY':
                parsedInput = schemas_1.CONNECT_BLUESKY_SCHEMA.parse(rawInput);
                break;
                break;
            case 'TWITTER_COOKIE':
                parsedInput = schemas_1.CONNECT_TWITTER_COOKIE_SCHEMA.parse(rawInput);
                break;
            default:
                throw new error_mapper_1.ServiceError('VALIDATION_ERROR', `${platform} is not a SIMPLE-credential platform`);
        }
        let validation;
        try {
            validation = await adapter.validateCredentials(parsedInput);
        }
        catch (e) {
            if (e instanceof adapter_interface_1.PublishError) {
                await this._audit.log({
                    userId,
                    action: 'TOKEN_FAIL',
                    platform,
                    ip: audit.ip,
                    userAgent: audit.userAgent,
                    metadata: { errorClass: e.errorClass, message: e.message },
                });
                throw new error_mapper_1.ServiceError(e.errorClass === 'AUTH' ? 'INVALID_CREDENTIALS' : 'VALIDATION_ERROR', e.message);
            }
            throw e;
        }
        const cipher = this._vault.encrypt(validation.credentials);
        const conn = await this._repo.upsert({
            userId,
            platform,
            type: connectionTypeFor(platform),
            platformAccountId: validation.identity.id,
            platformUsername: validation.identity.username,
            credentialsCipher: cipher,
            scopes: [],
        });
        await this._audit.log({
            userId,
            action: 'CONNECT',
            platform,
            ip: audit.ip,
            userAgent: audit.userAgent,
            metadata: { username: validation.identity.username },
        });
        return { id: conn.id, username: validation.identity.username };
    }
    async saveSimpleConnectionSkipValidation(userId, platform, rawInput, audit = {}) {
        const adapter = this._adapters.get(platform);
        if (adapter.kind !== 'SIMPLE') {
            throw new error_mapper_1.ServiceError('VALIDATION_ERROR', `${platform} is not a SIMPLE-credential platform`);
        }
        let parsedInput;
        switch (platform) {
            case 'TWITTER_COOKIE':
                parsedInput = schemas_1.CONNECT_TWITTER_COOKIE_SCHEMA.parse(rawInput);
                break;
            default:
                throw new error_mapper_1.ServiceError('VALIDATION_ERROR', `${platform} does not support skip-validation save`);
        }
        const cipher = this._vault.encrypt(parsedInput);
        const conn = await this._repo.upsert({
            userId,
            platform,
            type: connectionTypeFor(platform),
            platformAccountId: 'tauri-auto-captured',
            platformUsername: 'Connected via Auto-Capture',
            credentialsCipher: cipher,
            scopes: [],
        });
        await this._audit.log({
            userId,
            action: 'CONNECT',
            platform,
            ip: audit.ip,
            userAgent: audit.userAgent,
            metadata: { method: 'auto-capture', skipValidation: true },
        });
        return { id: conn.id, username: 'Connected via Auto-Capture' };
    }
    async disconnect(userId, platform, audit = {}) {
        const existing = await this._repo.findByPlatform(userId, platform);
        if (!existing) {
            throw new error_mapper_1.ServiceError('NOT_FOUND', `No connection found for ${platform}`);
        }
        await this._repo.deleteByPlatform(userId, platform);
        await this._audit.log({
            userId,
            action: 'DISCONNECT',
            platform,
            ip: audit.ip,
            userAgent: audit.userAgent,
        });
    }
    async getDecryptedCredentials(userId, platform) {
        const conn = await this._repo.findByPlatform(userId, platform);
        if (!conn)
            return null;
        if (conn.status === 'REVOKED') {
            throw new error_mapper_1.ServiceError('INVALID_CREDENTIALS', `${platform} connection is revoked — user must reconnect`);
        }
        return this._vault.decrypt(conn.credentialsCipher);
    }
};
exports.ConnectionsService = ConnectionsService;
exports.ConnectionsService = ConnectionsService = tslib_1.__decorate([
    (0, common_1.Injectable)(),
    tslib_1.__param(0, (0, common_1.Inject)(connections_repository_1.ConnectionRepository)),
    tslib_1.__param(1, (0, common_1.Inject)(audit_service_1.AuditLogService)),
    tslib_1.__param(2, (0, common_1.Inject)(token_vault_1.TokenVault)),
    tslib_1.__param(3, (0, common_1.Inject)(registry_1.AdapterRegistry)),
    tslib_1.__metadata("design:paramtypes", [connections_repository_1.ConnectionRepository,
        audit_service_1.AuditLogService,
        token_vault_1.TokenVault,
        registry_1.AdapterRegistry])
], ConnectionsService);
function isTierB(platform) {
    return (platform === 'LINKEDIN' ||
        platform === 'FACEBOOK' ||
        platform === 'INSTAGRAM' ||
        platform === 'YOUTUBE' ||
        platform === 'THREADS');
}
function connectionTypeFor(platform) {
    switch (platform) {
        case 'TWITTER':
        case 'LINKEDIN':
        case 'FACEBOOK':
        case 'INSTAGRAM':
        case 'YOUTUBE':
        case 'THREADS':
            return 'OAUTH';
        case 'DEVTO':
            return 'API_KEY';
        case 'DISCORD':
            return 'WEBHOOK';
        case 'TELEGRAM':
            return 'BOT_TOKEN';
        case 'BLUESKY':
        case 'WORDPRESS':
            return 'APP_PASSWORD';
        case 'TWITTER_COOKIE':
            return 'COOKIE';
        default:
            throw new Error(`Unknown or removed platform: ${platform}`);
    }
}
//# sourceMappingURL=connections.service.js.map