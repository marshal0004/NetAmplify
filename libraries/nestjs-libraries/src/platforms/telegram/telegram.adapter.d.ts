import type { PlatformAdapter, PlatformIdentity, AdapterCredentials, FormattedPost, PublishResult } from '../adapter.interface';
import type { Platform } from '@prisma/client';
export interface TelegramCredentials extends AdapterCredentials {
    botToken: string;
    channel: string;
    botUsername?: string;
}
export declare class TelegramAdapter implements PlatformAdapter {
    readonly platform: Platform;
    readonly name = "Telegram";
    readonly toolTip = "Paste your bot token + channel @username";
    readonly kind: "SIMPLE";
    configured(): boolean;
    validateCredentials(input: Record<string, string>): Promise<{
        identity: PlatformIdentity;
        credentials: TelegramCredentials;
    }>;
    publish(credentials: AdapterCredentials, formatted: FormattedPost): Promise<PublishResult>;
}
