// /home/z/my-project/netamplify-app/apps/backend/src/services/admin/admin.service.ts
// NetAmplify — AdminService (M8 admin panel, additive).
//
// GET /api/admin/users → [{ id, email, name, role, createdAt }] — the
// admin-only user table. The route is gated by AdminGuard (role ===
// 'ADMIN'); this service only maps the safe user records to the API view.

import { Injectable, Inject } from '@nestjs/common';
import { UsersService } from '@netamplify/nestjs-libraries/database/prisma/users/users.service';
import type { UserAdminRecord } from '@netamplify/nestjs-libraries/database/prisma/users/users.repository';

/** Safe user row for the admin table (never includes passwordHash). */
export interface AdminUserView {
  id: string;
  email: string;
  name: string;
  role: string;
  createdAt: string;
}

function toView(user: UserAdminRecord): AdminUserView {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    createdAt: user.createdAt.toISOString(),
  };
}

@Injectable()
export class AdminService {
  constructor(@Inject(UsersService) private readonly _users: UsersService) {}

  /** GET /api/admin/users — all users, newest first. */
  async listUsers(): Promise<AdminUserView[]> {
    const users = await this._users.listAll();
    return users.map(toView);
  }
}
