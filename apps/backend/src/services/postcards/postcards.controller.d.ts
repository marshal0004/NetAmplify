import type { Request } from 'express';
import { PostCardService, type PostCardView } from "../../../../../libraries/nestjs-libraries/src/database/prisma/postcards/postcards.service";
import { AiService, type AiContentMap } from "../../../../../libraries/nestjs-libraries/src/ai/ai.service";
export declare class PostCardController {
    private readonly _postcards;
    private readonly _ai;
    constructor(_postcards: PostCardService, _ai: AiService);
    list(page: string, pageSize: string, req: Request): Promise<{
        items: PostCardView[];
        total: number;
        page: number;
        pageSize: number;
    }>;
    get(id: string, req: Request): Promise<PostCardView>;
    create(body: unknown, req: Request): Promise<PostCardView>;
    update(id: string, body: unknown, req: Request): Promise<PostCardView>;
    delete(id: string, req: Request): Promise<void>;
    preview(id: string, platformParam: string, req: Request): Promise<import("@netamplify/nestjs-libraries/database/prisma/postcards/postcards.service").PostCardPreview>;
    generateAiContent(id: string, body: unknown, req: Request): Promise<{
        content: AiContentMap;
    }>;
}
