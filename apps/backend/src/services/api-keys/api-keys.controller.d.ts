import type { Request } from 'express';
import { ApiKeysRepository, type ApiKeyView } from "../../../../../libraries/nestjs-libraries/src/database/prisma/api-keys/api-keys.repository";
export declare class ApiKeysController {
    private readonly _apiKeys;
    constructor(_apiKeys: ApiKeysRepository);
    list(req: Request): Promise<ApiKeyView[]>;
    create(body: unknown, req: Request): Promise<{
        id: string;
        token: string;
    }>;
    revoke(id: string, req: Request): Promise<void>;
}
