// /home/z/my-project/netamplify-app/apps/backend/src/services/tags/tags.module.ts
// NetAmplify — TagsModule (M6 tags panel, additive).

import { Module } from '@nestjs/common';
import { TagsController } from './tags.controller';
import { TagsService } from './tags.service';
import { TagRepository, PostCardTagRepository } from '@netamplify/nestjs-libraries/database/prisma/tags/tags.repository';
import { PostCardRepository } from '@netamplify/nestjs-libraries/database/prisma/postcards/postcards.repository';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

@Module({
  imports: [],
  controllers: [TagsController],
  providers: [
    TagsService,
    TagRepository,
    PostCardTagRepository,
    PostCardRepository, // ownership check for /api/postcards/:id/tags attach/detach
    JwtAuthGuard,
  ],
  exports: [TagsService],
})
export class TagsModule {}
