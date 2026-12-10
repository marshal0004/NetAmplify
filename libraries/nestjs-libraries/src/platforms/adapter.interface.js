"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AdapterNotFoundError = exports.PlatformNotConfiguredError = exports.PublishError = void 0;
class PublishError extends Error {
    constructor(errorClass, message, cause, retryAfterSeconds) {
        super(message);
        this.errorClass = errorClass;
        this.cause = cause;
        this.retryAfterSeconds = retryAfterSeconds;
        this.name = 'PublishError';
    }
    get retryable() {
        return this.errorClass === 'RATE' || this.errorClass === 'NETWORK';
    }
}
exports.PublishError = PublishError;
class PlatformNotConfiguredError extends Error {
    constructor(platform) {
        super(`Platform ${platform} is not configured — required env vars missing. ` +
            `Add the credentials to .env and restart the app.`);
        this.platform = platform;
        this.name = 'PlatformNotConfiguredError';
    }
}
exports.PlatformNotConfiguredError = PlatformNotConfiguredError;
class AdapterNotFoundError extends Error {
    constructor(identifier) {
        super(`No adapter registered for platform "${identifier}".`);
        this.identifier = identifier;
        this.name = 'AdapterNotFoundError';
    }
}
exports.AdapterNotFoundError = AdapterNotFoundError;
//# sourceMappingURL=adapter.interface.js.map