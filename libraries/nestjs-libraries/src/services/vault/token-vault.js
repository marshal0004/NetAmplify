"use strict";
var TokenVault_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.TokenVault = exports.VaultTamperError = exports.VaultKeyMissingError = void 0;
const tslib_1 = require("tslib");
const crypto_1 = require("crypto");
const common_1 = require("@nestjs/common");
class VaultKeyMissingError extends Error {
    constructor(details) {
        super(`TokenVault: TOKEN_ENCRYPTION_KEY is invalid. ${details}. ` +
            `Generate a new one with: openssl rand -base64 32`);
        this.name = 'VaultKeyMissingError';
    }
}
exports.VaultKeyMissingError = VaultKeyMissingError;
class VaultTamperError extends Error {
    constructor(reason) {
        super(`TokenVault: ciphertext is corrupt or key is wrong — ${reason}`);
        this.name = 'VaultTamperError';
    }
}
exports.VaultTamperError = VaultTamperError;
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;
const KEY_LENGTH = 32;
function deriveKey(rawKey) {
    const trimmed = rawKey.trim();
    if (/^[A-Za-z0-9+/]{43}=?$/.test(trimmed)) {
        const buf = Buffer.from(trimmed, 'base64');
        if (buf.length === KEY_LENGTH)
            return buf;
    }
    if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
        return Buffer.from(trimmed, 'hex');
    }
    if (trimmed.length >= 32) {
        return (0, crypto_1.createHash)('sha256').update(trimmed).digest();
    }
    throw new VaultKeyMissingError(`Key must be 32 bytes (base64-encoded as ~44 chars or hex as 64 chars) ` +
        `or any passphrase ≥32 chars. Got ${trimmed.length} chars.`);
}
let TokenVault = TokenVault_1 = class TokenVault {
    constructor() {
        const rawKey = process.env.TOKEN_ENCRYPTION_KEY;
        if (!rawKey || rawKey.trim() === '') {
            throw new VaultKeyMissingError('TOKEN_ENCRYPTION_KEY env var is missing or empty.');
        }
        this.key = deriveKey(rawKey);
    }
    static withKey(key) {
        if (key.length !== KEY_LENGTH) {
            throw new VaultKeyMissingError(`Key must be exactly ${KEY_LENGTH} bytes; got ${key.length}.`);
        }
        const vault = Object.create(TokenVault_1.prototype);
        Object.defineProperty(vault, 'key', {
            value: key,
            writable: false,
            enumerable: false,
            configurable: false,
        });
        return vault;
    }
    encrypt(plaintext) {
        const json = JSON.stringify(plaintext);
        const buf = Buffer.from(json, 'utf8');
        const iv = (0, crypto_1.randomBytes)(IV_LENGTH);
        const cipher = (0, crypto_1.createCipheriv)('aes-256-gcm', this.key, iv, {
            authTagLength: AUTH_TAG_LENGTH,
        });
        const encrypted = Buffer.concat([cipher.update(buf), cipher.final()]);
        const authTag = cipher.getAuthTag();
        return [iv, authTag, encrypted]
            .map((b) => b.toString('base64'))
            .join('.');
    }
    decrypt(ciphertext) {
        if (typeof ciphertext !== 'string' || ciphertext.length === 0) {
            throw new VaultTamperError('ciphertext is empty or not a string');
        }
        const parts = ciphertext.split('.');
        if (parts.length !== 3) {
            throw new VaultTamperError(`expected 3 parts separated by ".", got ${parts.length}`);
        }
        let iv;
        let authTag;
        let encrypted;
        try {
            iv = Buffer.from(parts[0], 'base64');
            authTag = Buffer.from(parts[1], 'base64');
            encrypted = Buffer.from(parts[2], 'base64');
        }
        catch (_a) {
            throw new VaultTamperError('failed to base64-decode parts');
        }
        if (iv.length !== IV_LENGTH) {
            throw new VaultTamperError(`iv must be ${IV_LENGTH} bytes, got ${iv.length}`);
        }
        if (authTag.length !== AUTH_TAG_LENGTH) {
            throw new VaultTamperError(`authTag must be ${AUTH_TAG_LENGTH} bytes, got ${authTag.length}`);
        }
        const decipher = (0, crypto_1.createDecipheriv)('aes-256-gcm', this.key, iv, { authTagLength: AUTH_TAG_LENGTH });
        decipher.setAuthTag(authTag);
        let decrypted;
        try {
            decrypted = Buffer.concat([
                decipher.update(encrypted),
                decipher.final(),
            ]);
        }
        catch (e) {
            throw new VaultTamperError(`AES-GCM authentication failed: ${e.message}`);
        }
        try {
            return JSON.parse(decrypted.toString('utf8'));
        }
        catch (e) {
            throw new VaultTamperError(`decrypted bytes are not valid JSON: ${e.message}`);
        }
    }
    roundTrip(value) {
        const cipher = this.encrypt(value);
        const back = this.decrypt(cipher);
        try {
            return JSON.stringify(back) === JSON.stringify(value);
        }
        catch (_a) {
            return false;
        }
    }
};
exports.TokenVault = TokenVault;
exports.TokenVault = TokenVault = TokenVault_1 = tslib_1.__decorate([
    (0, common_1.Injectable)(),
    tslib_1.__metadata("design:paramtypes", [])
], TokenVault);
//# sourceMappingURL=token-vault.js.map