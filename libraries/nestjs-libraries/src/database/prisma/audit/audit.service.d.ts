import { PrismaService } from '../prisma.service';
import type { Prisma } from '@prisma/client';
export type AuditAction = 'LOGIN' | 'LOGIN_FAIL' | 'CONNECT' | 'DISCONNECT' | 'PUBLISH' | 'RETRY' | 'TOKEN_FAIL' | 'ACCOUNT_DELETE';
export declare function sanitizeMetadata(input: unknown): Prisma.InputJsonValue;
export declare class AuditLogService {
    private readonly _prisma;
    constructor(_prisma: PrismaService);
    log(params: {
        userId?: string | null;
        action: AuditAction;
        platform?: string;
        ip?: string;
        userAgent?: string;
        metadata?: Record<string, unknown>;
    }): Promise<void>;
}
