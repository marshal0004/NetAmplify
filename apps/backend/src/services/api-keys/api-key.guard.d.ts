import { CanActivate, ExecutionContext } from '@nestjs/common';
import { ApiKeysRepository } from "../../../../../libraries/nestjs-libraries/src/database/prisma/api-keys/api-keys.repository";
export declare class ApiKeyAuthGuard implements CanActivate {
    private readonly _apiKeys;
    constructor(_apiKeys: ApiKeysRepository);
    canActivate(context: ExecutionContext): Promise<boolean>;
}
