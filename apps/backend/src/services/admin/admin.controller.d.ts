import { AdminService, type AdminUserView } from './admin.service';
export declare class AdminController {
    private readonly _admin;
    constructor(_admin: AdminService);
    listUsers(): Promise<AdminUserView[]>;
}
