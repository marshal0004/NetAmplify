"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RETRY_AFTER_MAX_SECONDS = exports.RETRY_AFTER_MIN_SECONDS = exports.MAX_PUBLISH_RETRIES = void 0;
exports.backoffDelaySeconds = backoffDelaySeconds;
exports.isErrorClassRetryable = isErrorClassRetryable;
exports.clampRetryAfterSeconds = clampRetryAfterSeconds;
exports.classifyPublishError = classifyPublishError;
const adapter_interface_1 = require("./adapter.interface");
exports.MAX_PUBLISH_RETRIES = 3;
exports.RETRY_AFTER_MIN_SECONDS = 5;
exports.RETRY_AFTER_MAX_SECONDS = 600;
function backoffDelaySeconds(attempt) {
    return 30 * 2 ** Math.max(0, attempt);
}
function isErrorClassRetryable(errorClass) {
    return errorClass === 'RATE' || errorClass === 'NETWORK' || errorClass === 'UNKNOWN';
}
function clampRetryAfterSeconds(seconds) {
    if (seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) {
        return undefined;
    }
    return Math.min(Math.max(Math.round(seconds), exports.RETRY_AFTER_MIN_SECONDS), exports.RETRY_AFTER_MAX_SECONDS);
}
function classifyPublishError(err, options) {
    const { attempt, maxAttempts, targetInExpectedState = true } = options;
    if (!targetInExpectedState) {
        return {
            ok: false,
            action: 'stale',
            message: 'Target no longer in expected state (deleted, rescheduled or already terminal)',
            errorClass: 'UNKNOWN',
        };
    }
    const message = err instanceof Error ? err.message : String(err);
    if (err instanceof adapter_interface_1.PublishError) {
        switch (err.errorClass) {
            case 'AUTH':
                return { ok: false, action: 'fail', message, errorClass: 'AUTH' };
            case 'VALIDATION':
                return { ok: false, action: 'fail', message, errorClass: 'VALIDATION' };
            case 'QUOTA':
                return { ok: false, action: 'fail', message, errorClass: 'QUOTA' };
            case 'RATE':
                return Object.assign({ ok: false, action: 'retry', message, errorClass: 'RATE' }, (err.retryAfterSeconds !== undefined
                    ? { retryAfterSeconds: clampRetryAfterSeconds(err.retryAfterSeconds) }
                    : {}));
            case 'NETWORK':
                return { ok: false, action: 'retry', message, errorClass: 'NETWORK' };
        }
    }
    if (attempt + 1 >= maxAttempts) {
        return { ok: false, action: 'fail', message, errorClass: 'UNKNOWN' };
    }
    return { ok: false, action: 'retry', message, errorClass: 'UNKNOWN' };
}
//# sourceMappingURL=publish-outcome.js.map