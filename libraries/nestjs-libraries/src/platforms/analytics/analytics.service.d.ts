import { PrismaService } from '../../database/prisma/prisma.service';
import { TokenVault } from '../../services/vault/token-vault';
import type { Platform } from '@prisma/client';
export interface MetricValues {
    [key: string]: number | undefined;
}
export interface PlatformAnalyticsCapability {
    platform: Platform;
    post: boolean;
    metrics: string[];
}
export declare const ANALYTICS_CAPABILITIES: Record<string, PlatformAnalyticsCapability>;
export declare class MetricsUnavailableError extends Error {
    readonly platform: Platform;
    readonly reason: 'not_supported';
    constructor(platform: Platform, reason: 'not_supported');
}
export declare class AnalyticsService {
    private readonly _prisma;
    private readonly _vault;
    private readonly logger;
    constructor(_prisma: PrismaService, _vault: TokenVault);
    fetchDevtoPostMetrics(apiKey: string, platformPostId: string): Promise<MetricValues>;
    fetchBlueskyPostMetrics(accessJwt: string, did: string, recordKey: string): Promise<MetricValues>;
    fetchTargetMetrics(userId: string, platform: Platform, connectionId: string | null, platformPostId: string): Promise<MetricValues>;
    refreshPostMetrics(userId: string, postId: string): Promise<{
        refreshed: Array<{
            targetId: string;
            platform: string;
            metrics: MetricValues;
        }>;
        skipped: Array<{
            targetId: string;
            platform: string;
            reason: string;
        }>;
    }>;
    getPostMetrics(userId: string, postId: string): Promise<{
        postId: string;
        targets: Array<{
            targetId: string;
            platform: string;
            metrics: MetricValues | null;
            metricsAt: string | null;
            platformPostUrl: string | null;
        }>;
    }>;
    getSummary(userId: string, range: {
        from: Date;
        to: Date;
    }): Promise<{
        from: string;
        to: string;
        totals: {
            posts: number;
            success: number;
            failed: number;
            skipped: number;
            engagements: number;
        };
        byPlatform: Array<{
            platform: string;
            success: number;
            failed: number;
            engagements: number;
        }>;
    }>;
}
