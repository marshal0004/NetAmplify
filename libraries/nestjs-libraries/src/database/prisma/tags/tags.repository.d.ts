import { PrismaService } from '../prisma.service';
import type { Tag, PostCardTag } from '@prisma/client';
export type TagWithCards = Tag & {
    postCardTags: Array<{
        postCardId: string;
    }>;
};
export declare class TagRepository {
    private readonly _prisma;
    constructor(_prisma: PrismaService);
    listByUser(userId: string): Promise<TagWithCards[]>;
    findById(userId: string, id: string): Promise<TagWithCards | null>;
    findByName(userId: string, name: string): Promise<Tag | null>;
    create(userId: string, data: {
        name: string;
        color: string;
    }): Promise<TagWithCards>;
    update(userId: string, id: string, data: Partial<{
        name: string;
        color: string;
    }>): Promise<TagWithCards | null>;
    deleteById(userId: string, id: string): Promise<boolean>;
}
export declare class PostCardTagRepository {
    private readonly _prisma;
    constructor(_prisma: PrismaService);
    findExisting(postCardId: string, tagId: string): Promise<PostCardTag | null>;
    create(postCardId: string, tagId: string): Promise<PostCardTag>;
    deleteById(postCardId: string, tagId: string): Promise<boolean>;
}
