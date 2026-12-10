import type { Request } from 'express';
import { PublishService, type PublishResultView } from './publish.service';
import { PlaywrightPublishService } from './playwright-publish.service';
import { ConnectionsService } from "../../../../../libraries/nestjs-libraries/src/database/prisma/connections/connections.service";
export declare class PublishController {
    private readonly _publish;
    private readonly _playwright;
    private readonly _connections;
    constructor(_publish: PublishService, _playwright: PlaywrightPublishService, _connections: ConnectionsService);
    publish(postCardId: string, body: unknown, req: Request): Promise<PublishResultView>;
    list(page: string, pageSize: string, platform: string | undefined, status: string | undefined, req: Request): Promise<{
        items: PublishResultView[];
        total: number;
        page: number;
        pageSize: number;
    }>;
    get(id: string, req: Request): Promise<PublishResultView>;
    reschedule(id: string, body: unknown, req: Request): Promise<PublishResultView>;
    cancel(id: string, req: Request): Promise<void>;
    retry(postId: string, targetId: string, req: Request): Promise<{
        id: string;
        status: string;
    }>;
    publishTwitterViaWeb(body: unknown, req: Request): Promise<{
        id: string;
        url: string;
        success: boolean;
        error?: string;
    }>;
}
