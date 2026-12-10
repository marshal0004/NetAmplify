import type { PlatformAdapter, PkcePair, OAuthTokens, PlatformIdentity, AdapterCredentials, FormattedPost, PublishResult } from '../adapter.interface';
import type { Platform } from '@prisma/client';
import type { IStorageProvider } from '../../upload/storage.interface';
export interface InstagramCredentials extends AdapterCredentials {
    accessToken: string;
    igUserId?: string;
    username?: string;
}
export declare class InstagramAdapter implements PlatformAdapter {
    private readonly _storage;
    readonly platform: Platform;
    readonly name = "Instagram";
    readonly toolTip = "Connect your Instagram account (Standalone \u2014 no FB Page needed)";
    readonly kind: "OAUTH";
    private readonly logger;
    constructor(_storage: IStorageProvider);
    configured(): boolean;
    getAuthUrl(_pkce: PkcePair, state: string, redirectUri: string): string;
    exchangeCode(code: string, _pkce: PkcePair, redirectUri: string): Promise<OAuthTokens>;
    getIdentity(tokens: OAuthTokens): Promise<PlatformIdentity>;
    refresh(tokens: OAuthTokens): Promise<OAuthTokens>;
    refreshCredentials(credentials: AdapterCredentials): Promise<AdapterCredentials>;
    publish(credentials: AdapterCredentials, formatted: FormattedPost): Promise<PublishResult>;
}
export declare function rewriteLocalhostUrlForMeta(url: string): string;
