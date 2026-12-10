import type { PlatformAdapter, PlatformIdentity, AdapterCredentials, FormattedPost, PublishResult } from '../adapter.interface';
import type { Platform } from '@prisma/client';
export interface DiscordCredentials extends AdapterCredentials {
    webhookUrl: string;
    webhookId?: string;
}
export declare class DiscordAdapter implements PlatformAdapter {
    readonly platform: Platform;
    readonly name = "Discord";
    readonly toolTip = "Paste a webhook URL from your server";
    readonly kind: "SIMPLE";
    configured(): boolean;
    validateCredentials(input: Record<string, string>): Promise<{
        identity: PlatformIdentity;
        credentials: DiscordCredentials;
    }>;
    publish(credentials: AdapterCredentials, formatted: FormattedPost): Promise<PublishResult>;
}
