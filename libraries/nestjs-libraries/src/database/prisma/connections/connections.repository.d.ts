import { PrismaService } from '../prisma.service';
import type { Connection, Platform } from '@prisma/client';
export declare class ConnectionRepository {
    private readonly _prisma;
    constructor(_prisma: PrismaService);
    listByUser(userId: string): Promise<Array<Omit<Connection, 'credentialsCipher'> & {
        credentialsCipher: undefined;
    }>>;
    findByPlatform(userId: string, platform: Platform): Promise<Connection | null>;
    upsert(data: {
        userId: string;
        platform: Platform;
        type: 'OAUTH' | 'API_KEY' | 'WEBHOOK' | 'BOT_TOKEN' | 'APP_PASSWORD' | 'COOKIE';
        platformAccountId: string;
        platformUsername?: string;
        credentialsCipher: string;
        scopes: string[];
    }): Promise<Connection>;
    deleteByPlatform(userId: string, platform: Platform): Promise<void>;
    markRevoked(userId: string, platform: Platform): Promise<void>;
    touchUsed(userId: string, platform: Platform): Promise<void>;
    updateCredentials(userId: string, platform: Platform, credentialsCipher: string): Promise<void>;
}
