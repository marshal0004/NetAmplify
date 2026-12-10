import { JwtService } from '@nestjs/jwt';
import { UsersService } from "../../../../../libraries/nestjs-libraries/src/database/prisma/users/users.service";
import { AuditLogService } from "../../../../../libraries/nestjs-libraries/src/database/prisma/audit/audit.service";
export declare const BCRYPT_COST = 10;
export declare const JWT_EXPIRY_SECONDS: number;
export declare const RESET_TOKEN_TTL_SECONDS: number;
export interface AuditContext {
    ip?: string;
    userAgent?: string;
}
export interface JwtPayload {
    sub: string;
    email: string;
    iat?: number;
    exp?: number;
}
export interface AuthResult {
    user: {
        id: string;
        email: string;
        name: string;
    };
    accessToken: string;
    expiresAt: number;
}
export interface ResetTokenRecord {
    userId: string;
    token: string;
    hash: string;
    expiresAt: number;
}
type ResetStore = Map<string, {
    hash: string;
    expiresAt: number;
}>;
export declare class AuthService {
    private readonly _users;
    private readonly _audit;
    private readonly _jwt;
    private resetStore;
    private readonly resetTokenSecret;
    constructor(_users: UsersService, _audit: AuditLogService, _jwt: JwtService);
    withResetStore(store: ResetStore): this;
    signup(rawInput: unknown, audit?: AuditContext): Promise<AuthResult>;
    login(rawInput: unknown, audit?: AuditContext): Promise<AuthResult>;
    issueToken(user: {
        id: string;
        email: string;
    }): AuthResult;
    verifyToken(accessToken: string): JwtPayload;
    requestPasswordReset(rawInput: unknown, audit?: AuditContext): Promise<string | null>;
    confirmPasswordReset(rawInput: unknown, audit?: AuditContext): Promise<{
        userId: string;
    }>;
    getCurrentUser(userId: string): Promise<{
        id: string;
        email: string;
        name: string;
        role: string;
        timezoneName: string | null;
        sendSuccessEmails: boolean;
        sendFailureEmails: boolean;
    } | null>;
    deleteAccount(userId: string, audit?: AuditContext): Promise<void>;
}
export {};
