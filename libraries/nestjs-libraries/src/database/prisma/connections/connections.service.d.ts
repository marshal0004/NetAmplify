import type { Platform } from '@prisma/client';
import { ConnectionRepository } from './connections.repository';
import { AuditLogService } from '../audit/audit.service';
import { TokenVault } from "../../../services/vault/token-vault";
import { AdapterRegistry } from "../../../platforms/registry";
import { type AdapterCredentials, type OAuthTokens, type PlatformIdentity } from "../../../platforms/adapter.interface";
interface AuditContext {
    ip?: string;
    userAgent?: string;
}
export interface ConnectionView {
    id: string;
    platform: Platform;
    type: 'OAUTH' | 'API_KEY' | 'WEBHOOK' | 'BOT_TOKEN' | 'APP_PASSWORD' | 'COOKIE';
    platformUsername: string | null;
    platformAccountId: string;
    status: 'ACTIVE' | 'REVOKED' | 'ERROR';
    scopes: string[];
    lastUsedAt: string | null;
    lastValidatedAt: string | null;
    configured: boolean;
    tier: 'A' | 'B';
    connectedAt: string;
}
export declare class ConnectionsService {
    private readonly _repo;
    private readonly _audit;
    private readonly _vault;
    private readonly _adapters;
    constructor(_repo: ConnectionRepository, _audit: AuditLogService, _vault: TokenVault, _adapters: AdapterRegistry);
    list(userId: string): Promise<ConnectionView[]>;
    saveOAuthConnection(params: {
        userId: string;
        platform: Platform;
        tokens: OAuthTokens;
        identity: PlatformIdentity;
        audit?: AuditContext;
    }): Promise<{
        id: string;
        platformUsername: string;
    }>;
    saveSimpleConnection(userId: string, platform: Platform, rawInput: unknown, audit?: AuditContext): Promise<{
        id: string;
        username: string;
    }>;
    saveSimpleConnectionSkipValidation(userId: string, platform: Platform, rawInput: unknown, audit?: AuditContext): Promise<{
        id: string;
        username: string;
    }>;
    disconnect(userId: string, platform: Platform, audit?: AuditContext): Promise<void>;
    getDecryptedCredentials(userId: string, platform: Platform): Promise<AdapterCredentials | null>;
}
export {};
