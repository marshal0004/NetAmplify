import { PrismaService } from '../prisma.service';
import type { Platform } from '@prisma/client';
export declare class QuotaService {
    private readonly _prisma;
    constructor(_prisma: PrismaService);
    wouldExceedBudget(platform: Platform, now?: Date): Promise<boolean>;
    getUsed(platform: Platform, yearMonth?: string): Promise<number>;
    increment(platform: Platform, now?: Date): Promise<void>;
    getRemaining(platform: Platform, now?: Date): Promise<number>;
}
