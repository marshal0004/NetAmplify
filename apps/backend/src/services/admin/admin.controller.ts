// /home/z/my-project/netamplify-app/apps/backend/src/services/admin/admin.controller.ts
// NetAmplify — AdminController (M8 admin panel, additive).
//
// Per apps/web/CONVENTIONS.md (additive API contract):
//   GET /api/admin/users → [{ id, email, name, role, createdAt }]
//   Guarded by AdminGuard — non-ADMIN users get 403 (FORBIDDEN),
//   unauthenticated users get 401 from the base JwtAuthGuard.

import { Controller, Get, HttpCode, Inject, UseGuards } from '@nestjs/common';
import { AdminService, type AdminUserView } from './admin.service';
import { AdminGuard } from './admin.guard';
import { errorMapper } from '@netamplify/nestjs-libraries/services/error.mapper';

@Controller('api/admin')
@UseGuards(AdminGuard)
export class AdminController {
  constructor(@Inject(AdminService) private readonly _admin: AdminService) {}

  /**
   * GET /api/admin/users
   * 200 AdminUserView[] | 401 (unauthenticated) | 403 (not ADMIN)
   */
  @Get('users')
  @HttpCode(200)
  async listUsers(): Promise<AdminUserView[]> {
    try {
      return await this._admin.listUsers();
    } catch (e) {
      throw errorMapper(e);
    }
  }
}
