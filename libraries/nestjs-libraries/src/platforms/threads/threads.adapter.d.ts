import type { PlatformAdapter, PkcePair, OAuthTokens, PlatformIdentity, AdapterCredentials, FormattedPost, PublishResult } from '../adapter.interface';
import type { Platform } from '@prisma/client';
export interface ThreadsCredentials extends AdapterCredentials {
    accessToken: string;
    threadsUserId?: string;
    username?: string;
    refreshToken?: string;
}
export declare class ThreadsAdapter implements PlatformAdapter {
    readonly platform: Platform;
    readonly name = "Threads";
    readonly toolTip = "Connect your Threads account (Meta OAuth)";
    readonly kind: "OAUTH";
    configured(): boolean;
    getAuthUrl(_pkce: PkcePair, state: string, redirectUri: string): string;
    exchangeCode(code: string, _pkce: PkcePair, redirectUri: string): Promise<OAuthTokens>;
    getIdentity(tokens: OAuthTokens): Promise<PlatformIdentity>;
    refresh(tokens: OAuthTokens): Promise<OAuthTokens>;
    publish(credentials: AdapterCredentials, formatted: FormattedPost): Promise<PublishResult>;
}
