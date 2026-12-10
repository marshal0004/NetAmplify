import { OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { type Job } from 'bullmq';
import { Queue } from 'bullmq';
import { PrismaService } from '../database/prisma/prisma.service';
import { PostTargetRepository } from '../database/prisma/posts/posts.repository';
import { PostCardRepository } from '../database/prisma/postcards/postcards.repository';
import { ConnectionRepository } from '../database/prisma/connections/connections.repository';
import { QuotaService } from '../database/prisma/quota/quota.service';
import { AuditLogService } from '../database/prisma/audit/audit.service';
import { NotificationsService } from '../database/prisma/notifications/notifications.service';
import { TokenVault } from '../services/vault/token-vault';
import { AdapterRegistry } from '../platforms/registry';
import type { Platform } from '@prisma/client';
interface PublishJobData {
    postTargetId: string;
    postId: string;
    userId: string;
    postCardId: string;
    platform: Platform;
    connectionId: string | null;
}
export declare class PublishWorker implements OnModuleInit, OnModuleDestroy {
    private readonly _prisma;
    private readonly _targets;
    private readonly _postcards;
    private readonly _connections;
    private readonly _quota;
    private readonly _audit;
    private readonly _vault;
    private readonly _adapters;
    private readonly _notifications?;
    private readonly _publishQueue?;
    private readonly logger;
    private worker;
    constructor(_prisma: PrismaService, _targets: PostTargetRepository, _postcards: PostCardRepository, _connections: ConnectionRepository, _quota: QuotaService, _audit: AuditLogService, _vault: TokenVault, _adapters: AdapterRegistry, _notifications?: NotificationsService, _publishQueue?: Queue);
    onModuleInit(): void;
    onModuleDestroy(): void;
    private startWorker;
    processJob(job: Job<PublishJobData>): Promise<{
        success: boolean;
        skipped?: boolean;
    }>;
}
export {};
