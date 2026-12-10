import { UsersService } from "../../../../../libraries/nestjs-libraries/src/database/prisma/users/users.service";
export interface AdminUserView {
    id: string;
    email: string;
    name: string;
    role: string;
    createdAt: string;
}
export declare class AdminService {
    private readonly _users;
    constructor(_users: UsersService);
    listUsers(): Promise<AdminUserView[]>;
}
