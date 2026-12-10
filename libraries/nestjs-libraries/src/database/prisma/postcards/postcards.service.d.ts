import { PostCardRepository } from './postcards.repository';
import type { Platform } from '@prisma/client';
export interface PostCardView {
    id: string;
    title: string;
    summary: string;
    description: string;
    techStack: string[];
    repoUrl: string | null;
    liveUrl: string | null;
    imageUrl: string | null;
    mediaUrls: string[];
    createdAt: string;
    updatedAt: string;
}
export interface PostCardPreview {
    platform: Platform;
    formatted: {
        title?: string;
        body?: string;
        url?: string;
        hashtags?: string[];
        charCount: number;
        limit: number;
    };
}
export declare class PostCardService {
    private readonly _repo;
    constructor(_repo: PostCardRepository);
    list(userId: string, page?: number, pageSize?: number): Promise<{
        items: PostCardView[];
        total: number;
        page: number;
        pageSize: number;
    }>;
    get(userId: string, id: string): Promise<PostCardView>;
    create(userId: string, rawInput: unknown): Promise<PostCardView>;
    update(userId: string, id: string, rawInput: unknown): Promise<PostCardView>;
    delete(userId: string, id: string): Promise<void>;
    preview(userId: string, id: string, platform: Platform): Promise<PostCardPreview>;
}
