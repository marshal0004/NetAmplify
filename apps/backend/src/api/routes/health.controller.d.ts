import { PrismaService } from "../../../../../libraries/nestjs-libraries/src/database/prisma/prisma.service";
interface HealthResponse {
    db: 'up' | 'down';
    redis: 'up' | 'down';
    ts: number;
}
export declare class HealthController {
    private readonly _prisma;
    constructor(_prisma: PrismaService);
    check(): Promise<HealthResponse>;
}
export {};
