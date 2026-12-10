import { PrismaService } from '../prisma.service';
import type { Post, PostTarget, Platform } from '@prisma/client';
export interface PostCardView {
    id: string;
    title: string;
    summary: string;
    description: string;
    techStack: string[];
}
export declare class PostRepository {
    private readonly _prisma;
    constructor(_prisma: PrismaService);
    createWithTargets(userId: string, postCardId: string, requestId: string | undefined, targets: Array<{
        platform: Platform;
        connectionId: string | null;
        options?: Record<string, unknown>;
    }>, scheduledAt?: Date): Promise<{
        post: Post;
        targets: PostTarget[];
    }>;
    findByRequestId(userId: string, requestId: string): Promise<Post | null>;
    findById(userId: string, id: string): Promise<(Post & {
        targets: PostTarget[];
        postCard?: PostCardView;
    }) | null>;
    listByUser(userId: string, page?: number, pageSize?: number, filters?: {
        platform?: Platform;
        status?: string;
    }): Promise<{
        items: Array<Post & {
            targets: PostTarget[];
            postCard?: PostCardView;
        }>;
        total: number;
        page: number;
        pageSize: number;
    }>;
    updateScheduledAt(userId: string, id: string, scheduledAt: Date): Promise<Post | null>;
    deleteById(userId: string, id: string): Promise<boolean>;
}
export declare class PostTargetRepository {
    private readonly _prisma;
    constructor(_prisma: PrismaService);
    findById(postId: string, targetId: string): Promise<PostTarget | null>;
    updateStatus(targetId: string, status: 'QUEUED' | 'PUBLISHING' | 'SUCCESS' | 'FAILED' | 'SKIPPED', data?: {
        platformPostUrl?: string;
        platformPostId?: string;
        error?: string;
        errorClass?: string;
        attempts?: number;
        publishedAt?: Date;
    }): Promise<PostTarget>;
    markPublishing(targetId: string): Promise<PostTarget>;
    markSuccess(targetId: string, url: string, platformPostId: string): Promise<PostTarget>;
}
