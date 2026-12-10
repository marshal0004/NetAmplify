import { ExecutionContext } from '@nestjs/common';
declare const JwtAuthGuard_base: import("@nestjs/passport").Type<import("@nestjs/passport").IAuthGuard>;
export declare class JwtAuthGuard extends JwtAuthGuard_base {
    private readonly _logger;
    handleRequest<TUser = unknown>(err: unknown, user: unknown, info: unknown, context: ExecutionContext, _status?: unknown): TUser;
}
export {};
