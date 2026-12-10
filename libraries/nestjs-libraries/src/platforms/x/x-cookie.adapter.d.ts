import type { PlatformAdapter, PlatformIdentity, AdapterCredentials, FormattedPost, PublishResult } from '../adapter.interface';
import type { Platform } from '@prisma/client';
import { findChromiumBinary } from './chromium-binary';
export interface XCookieCredentials extends AdapterCredentials {
    authToken: string;
    ct0: string;
}
export { findChromiumBinary };
export declare class XCookieAdapter implements PlatformAdapter {
    private readonly _logger;
    readonly platform: Platform;
    readonly name = "X (Twitter)";
    readonly toolTip = "Log in to X (Twitter) \u2014 we auto-capture your session securely";
    readonly kind: "SIMPLE";
    configured(): boolean;
    validateCredentials(input: Record<string, string>): Promise<{
        identity: PlatformIdentity;
        credentials: XCookieCredentials;
    }>;
    publish(credentials: AdapterCredentials, formatted: FormattedPost): Promise<PublishResult>;
    private _submitTweet;
    private _verifyTweetOnProfile;
    private _navSafeQuery;
    private _readMediaForApi;
    private _classifySession;
    private _installCapture;
    private _dumpFailureDiagnostics;
}
