// /home/z/my-project/netamplify-app/apps/backend/src/api/api.module.ts
// NetAmplify — ApiModule (Phase 4: adds PostCardsModule + PublishModule;
// additive M3/M6/M8: TagsModule + AdminModule).

import { Module } from '@nestjs/common';
import { RootController } from '@netamplify/backend/api/routes/root.controller';
import { HealthController } from '@netamplify/backend/api/routes/health.controller';
import { IntegrationManager } from '@netamplify/nestjs-libraries/integrations/integration.manager';
import { AuthModule } from '@netamplify/backend/services/auth/auth.module';
import { ConnectionsModule } from '@netamplify/backend/services/connections/connections.module';
import { PostCardsModule } from '@netamplify/backend/services/postcards/postcards.module';
import { PublishModule } from '@netamplify/backend/services/publish/publish.module';
import { TagsModule } from '@netamplify/backend/services/tags/tags.module';
import { AdminModule } from '@netamplify/backend/services/admin/admin.module';
import { QueueModule } from '@netamplify/nestjs-libraries/queue/queue.module';
import { UploadModule } from '@netamplify/backend/services/upload/upload.module';
import { ApiKeysModule } from '@netamplify/backend/services/api-keys/api-keys.module';

/**
 * Phase 4 ApiModule:
 *   - RootController: /  (basic health ping)
 *   - HealthController: /api/health (DB + Redis checks)
 *   - AuthModule: /api/auth/* + /api/account + /api/user/* (M9 settings)
 *   - ConnectionsModule: /api/connections/* + /api/oauth/* (Phase 3)
 *   - PostCardsModule: /api/postcards/* (Phase 4 — CRUD + preview)
 *   - PublishModule: /api/postcards/:id/publish + /api/posts/* + retry +
 *     /api/notifications/* + /api/analytics/* (M9)
 *   - QueueModule: BullMQ publish queue + worker (Phase 4)
 *   - UploadModule: /api/upload (file upload for PostCard images/videos)
 *   - TagsModule (M6, additive): /api/tags + /api/postcards/:id/tags
 *   - AdminModule (M8, additive): /api/admin/users (ADMIN role only)
 *   - ApiKeysModule (M9, additive): /api/api-keys + /api/public/v1/*
 */
@Module({
  imports: [
    AuthModule,
    ConnectionsModule,
    PostCardsModule,
    PublishModule,
    TagsModule,
    AdminModule,
    QueueModule,
    UploadModule,
    ApiKeysModule,
  ],
  controllers: [RootController, HealthController],
  providers: [IntegrationManager],
  exports: [
    IntegrationManager,
    AuthModule,
    ConnectionsModule,
    PostCardsModule,
    PublishModule,
    TagsModule,
    AdminModule,
  ],
})
export class ApiModule {}
