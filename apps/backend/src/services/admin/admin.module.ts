// /home/z/my-project/netamplify-app/apps/backend/src/services/admin/admin.module.ts
// NetAmplify — AdminModule (M8 admin panel, additive).

import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';
import { AdminGuard } from './admin.guard';
import { UsersService } from '@netamplify/nestjs-libraries/database/prisma/users/users.service';
import { UserRepository } from '@netamplify/nestjs-libraries/database/prisma/users/users.repository';

@Module({
  imports: [],
  controllers: [AdminController],
  providers: [
    AdminService,
    AdminGuard,
    UsersService,
    UserRepository,
  ],
  exports: [AdminService],
})
export class AdminModule {}
