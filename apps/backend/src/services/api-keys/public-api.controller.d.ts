import type { Request } from 'express';
import { PublishService, type PublishResultView } from '../publish/publish.service';
import { type IStorageProvider } from "../../../../../libraries/nestjs-libraries/src/upload/storage.interface";
import { PostCardService, type PostCardView } from "../../../../../libraries/nestjs-libraries/src/database/prisma/postcards/postcards.service";
import { AiService, type AiContentMap } from "../../../../../libraries/nestjs-libraries/src/ai/ai.service";
import { ConnectionsService, type ConnectionView } from "../../../../../libraries/nestjs-libraries/src/database/prisma/connections/connections.service";
export declare class PublicApiController {
    private readonly _publish;
    private readonly _postcards;
    private readonly _ai;
    private readonly _conn;
    private readonly _storage;
    constructor(_publish: PublishService, _postcards: PostCardService, _ai: AiService, _conn: ConnectionsService, _storage: IStorageProvider);
    list(page: string, pageSize: string, status: string, req: Request): Promise<{
        items: PublishResultView[];
        total: number;
        page: number;
        pageSize: number;
    }>;
    cancel(id: string, req: Request): Promise<{
        ok: boolean;
        id: string;
        status: string;
    }>;
    upload(file: Express.Multer.File | undefined, req: Request): Promise<{
        url: string;
        filename: string;
        size: number;
        mimeType: string;
    }>;
    vision(body: unknown, req: Request): Promise<{
        description: string;
    }>;
    get(id: string, req: Request): Promise<PublishResultView>;
    connections(req: Request): Promise<ConnectionView[]>;
    listPostCards(page: string, pageSize: string, req: Request): Promise<{
        items: PostCardView[];
        total: number;
        page: number;
        pageSize: number;
    }>;
    createPostCard(body: unknown, req: Request): Promise<PostCardView>;
    generateAiContent(id: string, body: unknown, req: Request): Promise<{
        content: AiContentMap;
    }>;
    publish(postCardId: string, body: unknown, req: Request): Promise<PublishResultView>;
}
