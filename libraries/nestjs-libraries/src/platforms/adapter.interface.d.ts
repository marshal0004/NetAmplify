import type { Platform } from '@prisma/client';
export type AdapterCredentials = Record<string, unknown>;
export interface FormattedPost {
    title: string;
    body: string;
    url?: string;
    hashtags?: string[];
    options?: Record<string, unknown>;
}
export interface PublishResult {
    url: string;
    id: string;
    pending?: boolean;
    pendingId?: string;
}
export interface PkcePair {
    code_verifier: string;
    code_challenge: string;
    code_challenge_method: 'S256';
}
export interface OAuthTokens {
    accessToken: string;
    refreshToken?: string;
    expiresAt?: number;
    scopes?: string[];
}
export interface PlatformIdentity {
    id: string;
    username: string;
}
export type ErrorClass = 'AUTH' | 'RATE' | 'VALIDATION' | 'NETWORK' | 'QUOTA';
export declare class PublishError extends Error {
    readonly errorClass: ErrorClass;
    readonly cause?: unknown;
    readonly retryAfterSeconds?: number;
    constructor(errorClass: ErrorClass, message: string, cause?: unknown, retryAfterSeconds?: number);
    get retryable(): boolean;
}
export interface PlatformAdapter {
    readonly platform: Platform;
    readonly name: string;
    readonly toolTip: string;
    readonly kind: 'OAUTH' | 'SIMPLE';
    configured(): boolean;
    getAuthUrl?(pkce: PkcePair, state: string, redirectUri: string): string;
    exchangeCode?(code: string, pkce: PkcePair, redirectUri: string): Promise<OAuthTokens>;
    getIdentity?(tokens: OAuthTokens): Promise<PlatformIdentity>;
    refresh?(tokens: OAuthTokens): Promise<OAuthTokens>;
    refreshCredentials?(credentials: AdapterCredentials): Promise<AdapterCredentials>;
    validateCredentials?(input: Record<string, string>): Promise<{
        identity: PlatformIdentity;
        credentials: AdapterCredentials;
    }>;
    publish(credentials: AdapterCredentials, formatted: FormattedPost): Promise<PublishResult>;
}
export declare class PlatformNotConfiguredError extends Error {
    readonly platform: Platform;
    constructor(platform: Platform);
}
export declare class AdapterNotFoundError extends Error {
    readonly identifier: string;
    constructor(identifier: string);
}
