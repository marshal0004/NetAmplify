import type { PlatformAdapter, PkcePair, OAuthTokens, PlatformIdentity, AdapterCredentials, FormattedPost, PublishResult } from '../adapter.interface';
import type { Platform } from '@prisma/client';
export interface FacebookCredentials extends AdapterCredentials {
    accessToken: string;
    longLivedUserToken?: string;
    expiresAt?: number;
    userId: string;
    pageId?: string;
    pageName?: string;
    pageAccessToken?: string;
    instagramBusinessAccountId?: string;
}
export declare class FacebookAdapter implements PlatformAdapter {
    readonly platform: Platform;
    readonly name = "Facebook";
    readonly toolTip = "Connect your Facebook Page (OAuth via Meta)";
    readonly kind: "OAUTH";
    configured(): boolean;
    getAuthUrl(_pkce: PkcePair, state: string, redirectUri: string): string;
    exchangeCode(code: string, _pkce: PkcePair, redirectUri: string): Promise<OAuthTokens>;
    getIdentity(tokens: OAuthTokens): Promise<PlatformIdentity>;
    publish(credentials: AdapterCredentials, formatted: FormattedPost): Promise<PublishResult>;
}
