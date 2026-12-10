import { UserRepository, type UserAdminRecord } from './users.repository';
import type { User, Prisma } from '@prisma/client';
export declare class UsersService {
    private readonly _userRepo;
    constructor(_userRepo: UserRepository);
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
}
