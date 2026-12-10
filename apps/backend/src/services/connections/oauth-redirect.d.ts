import type { Platform } from '@prisma/client';
export interface HeaderSource {
    get(name: string): string | undefined;
    protocol?: string;
}
export declare function resolveRequestOrigin(req: HeaderSource): string;
export declare function buildOAuthRedirectUri(req: HeaderSource, platform: Platform, publicAppUrl?: string): string;
export declare function buildOAuthFrontendUrl(req: HeaderSource): string;
export declare function isHttpsRequest(req: HeaderSource): boolean;
