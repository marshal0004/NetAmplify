import { TagRepository, PostCardTagRepository } from "../../../../../libraries/nestjs-libraries/src/database/prisma/tags/tags.repository";
import { PostCardRepository } from "../../../../../libraries/nestjs-libraries/src/database/prisma/postcards/postcards.repository";
export interface TagView {
    id: string;
    name: string;
    color: string;
    createdAt: string;
    postCardIds: string[];
}
export declare class TagsService {
    private readonly _tags;
    private readonly _postCardTags;
    private readonly _postcards;
    constructor(_tags: TagRepository, _postCardTags: PostCardTagRepository, _postcards: PostCardRepository);
    list(userId: string): Promise<TagView[]>;
    create(userId: string, rawInput: unknown): Promise<TagView>;
    update(userId: string, id: string, rawInput: unknown): Promise<TagView>;
    delete(userId: string, id: string): Promise<void>;
    attach(userId: string, postCardId: string, rawInput: unknown): Promise<{
        ok: true;
    }>;
    detach(userId: string, postCardId: string, tagId: string): Promise<void>;
}
