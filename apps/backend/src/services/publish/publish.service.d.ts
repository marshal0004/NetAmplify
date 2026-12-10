import { PostRepository, PostTargetRepository, type PostCardView } from "../../../../../libraries/nestjs-libraries/src/database/prisma/posts/posts.repository";
import { PostCardRepository } from "../../../../../libraries/nestjs-libraries/src/database/prisma/postcards/postcards.repository";
import { ConnectionRepository } from "../../../../../libraries/nestjs-libraries/src/database/prisma/connections/connections.repository";
import { QuotaService } from "../../../../../libraries/nestjs-libraries/src/database/prisma/quota/quota.service";
import { AuditLogService } from "../../../../../libraries/nestjs-libraries/src/database/prisma/audit/audit.service";
import type { Platform } from '@prisma/client';
import { Queue } from 'bullmq';
interface AuditContext {
    ip?: string;
    userAgent?: string;
}
export interface PublishResultView {
    post: {
        id: string;
        createdAt: string;
        postCardId: string;
        scheduledAt: string | null;
        postCard?: PostCardView | null;
        targets: Array<{
            id: string;
            platform: Platform;
            status: 'QUEUED' | 'PUBLISHING' | 'SUCCESS' | 'FAILED' | 'SKIPPED';
            error?: string | null;
            platformPostUrl?: string | null;
            attempts?: number;
            publishedAt?: string | null;
        }>;
    };
}
export declare class PublishService {
    private readonly _posts;
    private readonly _targets;
    private readonly _postcards;
    private readonly _connections;
    private readonly _quota;
    private readonly _audit;
    private readonly _publishQueue;
    constructor(_posts: PostRepository, _targets: PostTargetRepository, _postcards: PostCardRepository, _connections: ConnectionRepository, _quota: QuotaService, _audit: AuditLogService, _publishQueue: Queue);
    publish(userId: string, postCardId: string, rawInput: unknown, audit?: AuditContext): Promise<PublishResultView>;
    retry(userId: string, postId: string, targetId: string, audit?: AuditContext): Promise<{
        id: string;
        status: string;
    }>;
    list(userId: string, page?: number, pageSize?: number, filters?: {
        platform?: Platform;
        status?: string;
    }): Promise<{
        items: PublishResultView[];
        total: number;
        page: number;
        pageSize: number;
    }>;
    get(userId: string, postId: string): Promise<PublishResultView>;
    reschedule(userId: string, postId: string, rawInput: unknown): Promise<PublishResultView>;
    cancel(userId: string, postId: string): Promise<void>;
    private toView;
}
export {};
