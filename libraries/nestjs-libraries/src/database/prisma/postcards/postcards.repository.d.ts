import { PrismaService } from '../prisma.service';
import type { PostCard } from '@prisma/client';
export interface PostCardListResult {
    items: PostCard[];
    total: number;
    page: number;
    pageSize: number;
}
export declare class PostCardRepository {
    private readonly _prisma;
    constructor(_prisma: PrismaService);
    listByUser(userId: string, page?: number, pageSize?: number): Promise<PostCardListResult>;
    findById(userId: string, id: string): Promise<PostCard | null>;
    create(userId: string, data: {
        title: string;
        summary: string;
        description: string;
        techStack: string[];
        repoUrl?: string;
        liveUrl?: string;
        imageUrl?: string;
        mediaUrls: string[];
    }): Promise<PostCard>;
    update(userId: string, id: string, data: Partial<{
        title: string;
        summary: string;
        description: string;
        techStack: string[];
        repoUrl: string | null;
        liveUrl: string | null;
        imageUrl: string | null;
        mediaUrls: string[];
    }>): Promise<PostCard | null>;
    delete(userId: string, id: string): Promise<boolean>;
}
