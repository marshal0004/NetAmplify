import type { Request } from 'express';
import { ConnectionsService, type ConnectionView } from "../../../../../libraries/nestjs-libraries/src/database/prisma/connections/connections.service";
import { TwitterCaptureService } from './twitter-capture.service';
export declare class ConnectionsController {
    private readonly _conn;
    private readonly _twitterCapture;
    constructor(_conn: ConnectionsService, _twitterCapture: TwitterCaptureService);
    list(req: Request): Promise<ConnectionView[]>;
    connectDevto(body: unknown, req: Request): Promise<{
        id: string;
        username: string;
    }>;
    connectDiscord(body: unknown, req: Request): Promise<{
        id: string;
        username: string;
    }>;
    connectTelegram(body: unknown, req: Request): Promise<{
        id: string;
        username: string;
    }>;
    connectBluesky(body: unknown, req: Request): Promise<{
        id: string;
        username: string;
    }>;
    connectTwitterCookie(body: unknown, req: Request): Promise<{
        id: string;
        username: string;
    }>;
    captureTwitterLogin(req: Request): Promise<{
        id: string;
        username: string;
    }>;
    disconnect(platformParam: string, req: Request): Promise<void>;
    autoCapture(platformParam: string, body: unknown, req: Request): Promise<{
        id: string;
        username: string;
    }>;
    getCookies(platformParam: string, req: Request): Promise<{
        cookies: Record<string, string>;
    }>;
}
