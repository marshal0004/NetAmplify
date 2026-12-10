import { HttpException } from '@nestjs/common';
export type ServiceErrorCode = 'VALIDATION_ERROR' | 'UNAUTHENTICATED' | 'FORBIDDEN' | 'NOT_FOUND' | 'CONFLICT' | 'EMAIL_TAKEN' | 'INVALID_CREDENTIALS' | 'INVALID_TOKEN' | 'TOKEN_EXPIRED' | 'RATE_LIMITED' | 'OAUTH_EXCHANGE_FAILED' | 'BAD_STATE' | 'PLATFORM_NOT_CONFIGURED' | 'QUOTA_EXCEEDED' | 'INTERNAL';
export declare class ServiceError extends Error {
    readonly code: ServiceErrorCode;
    readonly fieldErrors?: Record<string, string>;
    readonly cause?: unknown;
    constructor(code: ServiceErrorCode, message: string, fieldErrors?: Record<string, string>, cause?: unknown);
}
export declare function errorMapper(error: unknown): HttpException;
