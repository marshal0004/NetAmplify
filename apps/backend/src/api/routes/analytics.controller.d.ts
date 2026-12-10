import type { Request } from 'express';
import { AnalyticsService } from "../../../../../libraries/nestjs-libraries/src/platforms/analytics/analytics.service";
export declare class AnalyticsController {
    private readonly _analytics;
    constructor(_analytics: AnalyticsService);
    summary(from: string | undefined, to: string | undefined, req: Request): Promise<{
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
    postMetrics(params: {
        id: string;
    }, req: Request): Promise<{
        postId: string;
        targets: Array<{
            targetId: string;
            platform: string;
            metrics: import("@netamplify/nestjs-libraries/platforms/analytics/analytics.service").MetricValues | null;
            metricsAt: string | null;
            platformPostUrl: string | null;
        }>;
    }>;
    refresh(body: unknown, req: Request): Promise<{
        refreshed: Array<{
            targetId: string;
            platform: string;
            metrics: import("@netamplify/nestjs-libraries/platforms/analytics/analytics.service").MetricValues;
        }>;
        skipped: Array<{
            targetId: string;
            platform: string;
            reason: string;
        }>;
    }>;
    capabilities(): {
        platforms: import("@netamplify/nestjs-libraries/platforms/analytics/analytics.service").PlatformAnalyticsCapability[];
    };
}
