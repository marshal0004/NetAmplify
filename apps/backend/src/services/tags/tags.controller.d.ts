import type { Request } from 'express';
import { TagsService, type TagView } from './tags.service';
export declare class TagsController {
    private readonly _tags;
    constructor(_tags: TagsService);
    list(req: Request): Promise<TagView[]>;
    create(body: unknown, req: Request): Promise<TagView>;
    update(id: string, body: unknown, req: Request): Promise<TagView>;
    delete(id: string, req: Request): Promise<void>;
    attach(postCardId: string, body: unknown, req: Request): Promise<{
        ok: true;
    }>;
    detach(postCardId: string, tagId: string, req: Request): Promise<void>;
}
