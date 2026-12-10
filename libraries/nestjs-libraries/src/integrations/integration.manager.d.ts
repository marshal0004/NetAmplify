export declare const NETAMPLIFY_PLATFORMS: readonly ["DISCORD", "DEVTO", "TELEGRAM", "BLUESKY", "LINKEDIN"];
export type NetAmplifyPlatform = (typeof NETAMPLIFY_PLATFORMS)[number];
export declare const TIER_A_PLATFORMS: ReadonlyArray<NetAmplifyPlatform>;
export declare const TIER_B_PLATFORMS: ReadonlyArray<NetAmplifyPlatform>;
export declare class IntegrationManager {
    configured(identifier: string): boolean;
    getTier(identifier: string): 'A' | 'B';
    getAllowedSocialsIntegrations(): string[];
    isHiddenProvider(identifier: string): boolean;
}
