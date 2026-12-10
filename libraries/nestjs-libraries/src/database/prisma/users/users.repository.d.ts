import { PrismaService } from '../prisma.service';
import type { User, Prisma } from '@prisma/client';
export type UserAdminRecord = Pick<User, 'id' | 'email' | 'name' | 'role' | 'createdAt'>;
export declare class UserRepository {
    private readonly _prisma;
    constructor(_prisma: PrismaService);
    findByEmail(email: string): Promise<User | null>;
    findById(id: string): Promise<User | null>;
    createWithProfile(data: {
        email: string;
        passwordHash: string;
        name: string;
        profile?: Prisma.ProfileUncheckedCreateNestedOneWithoutUserInput;
    }): Promise<User>;
    updatePasswordHash(userId: string, passwordHash: string): Promise<void>;
    listAll(): Promise<UserAdminRecord[]>;
    hardDelete(userId: string): Promise<void>;
    updateTimezone(userId: string, timezoneName: string | null): Promise<void>;
    updateEmailNotifications(userId: string, prefs: {
        sendSuccessEmails?: boolean;
        sendFailureEmails?: boolean;
    }): Promise<void>;
    static stripPasswordHash(user: User): Omit<User, 'passwordHash'>;
}
