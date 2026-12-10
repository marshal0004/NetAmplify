import type { PlatformAdapter, PkcePair, OAuthTokens, PlatformIdentity, AdapterCredentials, FormattedPost, PublishResult } from '../adapter.interface';
import type { Platform } from '@prisma/client';
export interface LinkedInCredentials extends AdapterCredentials {
    accessToken: string;
    expiresAt?: number;
    scopes: string[];
    memberId?: string;
}
export declare class LinkedInAdapter implements PlatformAdapter {
    readonly platform: Platform;
    readonly name = "LinkedIn";
    readonly toolTip = "Connect with your LinkedIn account (OAuth)";
    readonly kind: "OAUTH";
    configured(): boolean;
    getAuthUrl(pkce: PkcePair, state: string, redirectUri: string): string;
    exchangeCode(code: string, pkce: PkcePair, redirectUri: string): Promise<OAuthTokens>;
    getIdentity(tokens: OAuthTokens): Promise<PlatformIdentity>;
    publish(credentials: AdapterCredentials, formatted: FormattedPost): Promise<PublishResult>;
}
