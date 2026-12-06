// /home/z/my-project/netamplify-app/apps/backend/src/services/api-keys/api-keys.module.ts
// NetAmplify — ApiKeysModule (M9): dashboard key management + the public
// automation API. Postiz public-api.module.ts wiring rule: JWT and API-key
// auth never mix — /api/api-keys/* is JwtAuthGuard (dashboard), /api/public/
// v1/* is ApiKeyAuthGuard (keys), and the two controllers never share a tree.

import { Module } from '@nestjs/common';
import { ApiKeysController } from './api-keys.controller';
import { PublicApiController } from './public-api.controller';
import { ApiKeyAuthGuard } from './api-key.guard';
import { ApiKeysRepository } from '@netamplify/nestjs-libraries/database/prisma/api-keys/api-keys.repository';
import { PublishModule } from '../publish/publish.module';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

@Module({
  imports: [PublishModule], // PublishService for the public publish route
  controllers: [ApiKeysController, PublicApiController],
  providers: [ApiKeysRepository, ApiKeyAuthGuard, JwtAuthGuard],
  exports: [ApiKeysRepository],
})
export class ApiKeysModule {}
