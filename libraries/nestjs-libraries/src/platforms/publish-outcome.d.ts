import { type ErrorClass } from './adapter.interface';
export type PublishOutcome = {
    ok: true;
} | {
    ok: false;
    action: 'retry' | 'fail' | 'stale';
    message: string;
    errorClass: ErrorClass | 'UNKNOWN';
    retryAfterSeconds?: number;
};
export declare const MAX_PUBLISH_RETRIES = 3;
export declare const RETRY_AFTER_MIN_SECONDS = 5;
export declare const RETRY_AFTER_MAX_SECONDS = 600;
export declare function backoffDelaySeconds(attempt: number): number;
export declare function isErrorClassRetryable(errorClass: ErrorClass | 'UNKNOWN'): boolean;
export declare function clampRetryAfterSeconds(seconds: number | undefined): number | undefined;
export declare function classifyPublishError(err: unknown, options: {
    attempt: number;
    maxAttempts: number;
    targetInExpectedState?: boolean;
}): PublishOutcome;
