import type { PlatformAdapter, PkcePair, OAuthTokens, PlatformIdentity, AdapterCredentials, FormattedPost, PublishResult } from '../adapter.interface';
import type { Platform } from '@prisma/client';
export interface YouTubeCredentials extends AdapterCredentials {
    accessToken: string;
    refreshToken?: string;
    channelId?: string;
    channelTitle?: string;
}
export declare class YouTubeAdapter implements PlatformAdapter {
    readonly platform: Platform;
    readonly name = "YouTube";
    readonly toolTip = "Connect your YouTube channel (Google OAuth)";
    readonly kind: "OAUTH";
    configured(): boolean;
    getAuthUrl(pkce: PkcePair, state: string, redirectUri: string): string;
    exchangeCode(code: string, pkce: PkcePair, redirectUri: string): Promise<OAuthTokens>;
    getIdentity(tokens: OAuthTokens): Promise<PlatformIdentity>;
    refresh(tokens: OAuthTokens): Promise<OAuthTokens>;
    refreshCredentials(credentials: AdapterCredentials): Promise<AdapterCredentials>;
    publish(credentials: AdapterCredentials, formatted: FormattedPost): Promise<PublishResult>;
}
export declare function resolveVideoUrl(url: string): string;
