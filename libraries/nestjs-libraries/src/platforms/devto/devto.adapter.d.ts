import type { PlatformAdapter, PlatformIdentity, AdapterCredentials, FormattedPost, PublishResult } from '../adapter.interface';
import type { Platform } from '@prisma/client';
export interface DevtoCredentials extends AdapterCredentials {
    apiKey: string;
}
export declare class DevtoAdapter implements PlatformAdapter {
    readonly platform: Platform;
    readonly name = "Dev.to";
    readonly toolTip = "Paste your Dev.to API key";
    readonly kind: "SIMPLE";
    configured(): boolean;
    validateCredentials(input: Record<string, string>): Promise<{
        identity: PlatformIdentity;
        credentials: DevtoCredentials;
    }>;
    publish(credentials: AdapterCredentials, formatted: FormattedPost): Promise<PublishResult>;
}
