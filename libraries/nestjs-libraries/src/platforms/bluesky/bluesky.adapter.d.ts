import type { PlatformAdapter, PlatformIdentity, AdapterCredentials, FormattedPost, PublishResult } from '../adapter.interface';
import type { Platform } from '@prisma/client';
export interface BlueskyCredentials extends AdapterCredentials {
    accessJwt: string;
    refreshJwt: string;
    did: string;
    handle: string;
}
export declare class BlueskyAdapter implements PlatformAdapter {
    readonly platform: Platform;
    readonly name = "Bluesky";
    readonly toolTip = "Paste your handle + App Password";
    readonly kind: "SIMPLE";
    configured(): boolean;
    validateCredentials(input: Record<string, string>): Promise<{
        identity: PlatformIdentity;
        credentials: BlueskyCredentials;
    }>;
    refreshCredentials(credentials: AdapterCredentials): Promise<AdapterCredentials>;
    publish(credentials: AdapterCredentials, formatted: FormattedPost): Promise<PublishResult>;
    private readMediaBytes;
    private uploadImageEmbed;
    private uploadVideoEmbed;
    private getServiceJwt;
}
