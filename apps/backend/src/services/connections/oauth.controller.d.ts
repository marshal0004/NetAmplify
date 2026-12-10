import { JwtService } from '@nestjs/jwt';
import type { Request, Response } from 'express';
import { ConnectionsService } from "../../../../../libraries/nestjs-libraries/src/database/prisma/connections/connections.service";
import { AdapterRegistry } from "../../../../../libraries/nestjs-libraries/src/platforms/registry";
export declare class OAuthController {
    private readonly _adapters;
    private readonly _conn;
    private readonly _jwt;
    private readonly _logger;
    constructor(_adapters: AdapterRegistry, _conn: ConnectionsService, _jwt: JwtService);
    start(platformParam: string, token: string, req: Request, res: Response): Promise<void>;
    callback(platformParam: string, code: string, state: string, req: Request, res: Response): Promise<void>;
}
