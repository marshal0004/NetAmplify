import type { Request } from 'express';
import { AuthService, type AuthResult } from "../../services/auth/auth.service";
import { UserRepository } from "../../../../../libraries/nestjs-libraries/src/database/prisma/users/users.repository";
export declare class AuthController {
    private readonly _auth;
    constructor(_auth: AuthService);
    signup(body: unknown, req: Request): Promise<AuthResult>;
    login(body: unknown, req: Request): Promise<AuthResult>;
    logout(): Promise<void>;
    me(req: Request): Promise<{
        id: string;
        email: string;
        name: string;
        role: string;
    }>;
    resetRequest(body: unknown, req: Request): Promise<void>;
    resetConfirm(body: unknown, req: Request): Promise<void>;
}
export declare class AccountController {
    private readonly _auth;
    constructor(_auth: AuthService);
    deleteAccount(req: Request): Promise<void>;
}
export declare class UserController {
    private readonly _users;
    constructor(_users: UserRepository);
    updateTimezone(body: unknown, req: Request): Promise<{
        ok: true;
    }>;
    updateEmailNotifications(body: unknown, req: Request): Promise<{
        ok: true;
    }>;
}
