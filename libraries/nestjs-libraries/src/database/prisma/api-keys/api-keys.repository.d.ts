import { PrismaService } from '../prisma.service';
import type { ApiKey } from '@prisma/client';
export interface ApiKeyView {
    id: string;
    name: string;
    prefix: string;
    lastUsedAt: string | null;
    createdAt: string;
}
export declare const API_KEY_PREFIX = "na_";
export declare function sha256Hex(input: string): string;
export declare function randomToken(bytes: number): string;
export declare class ApiKeysRepository {
    private readonly _prisma;
    constructor(_prisma: PrismaService);
    createApiKey(userId: string, name: string): Promise<{
        id: string;
        token: string;
    }>;
    listByUser(userId: string): Promise<ApiKeyView[]>;
    revoke(userId: string, keyId: string): Promise<boolean>;
    findUserByToken(token: string): Promise<{
        userId: string;
        keyId: string;
    } | null>;
    static toView(row: ApiKey): ApiKeyView;
}
