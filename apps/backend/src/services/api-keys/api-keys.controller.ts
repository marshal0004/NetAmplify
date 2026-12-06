// /home/z/my-project/netamplify-app/apps/backend/src/services/api-keys/api-keys.controller.ts
// NetAmplify — ApiKeysController (M9, postflare worker/routes/settings.ts
// keys endpoints, adapted to the JWT-authenticated dashboard tree):
//
//   GET    /api/api-keys        → ApiKeyView[] (name + prefix only, NO hash)
//   POST   /api/api-keys        → 201 { id, token } — the raw token is
//                                 returned EXACTLY ONCE (postflare createApiKey)
//   DELETE /api/api-keys/:id    → 204 | 404 (ownership-scoped revoke)

import { Body, Controller, Delete, Get, HttpCode, Param, Post, Req, UseGuards, Inject } from '@nestjs/common';
import type { Request } from 'express';
import {
  ApiKeysRepository,
  type ApiKeyView,
} from '@netamplify/nestjs-libraries/database/prisma/api-keys/api-keys.repository';
import { API_KEY_CREATE_SCHEMA } from '@netamplify/nestjs-libraries/validation/schemas';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { errorMapper, ServiceError } from '@netamplify/nestjs-libraries/services/error.mapper';

function getUserId(req: Request): string {
  const user = req.user as { id?: string } | undefined;
  if (!user?.id) {
    throw new ServiceError('UNAUTHENTICATED', 'Authentication required');
  }
  return user.id;
}

@Controller('api/api-keys')
@UseGuards(JwtAuthGuard)
export class ApiKeysController {
  constructor(
    @Inject(ApiKeysRepository) private readonly _apiKeys: ApiKeysRepository,
  ) {}

  /** GET /api/api-keys — the user's keys (prefix display form). */
  @Get()
  @HttpCode(200)
  async list(@Req() req: Request): Promise<ApiKeyView[]> {
    try {
      return await this._apiKeys.listByUser(getUserId(req));
    } catch (e) {
      throw errorMapper(e);
    }
  }

  /**
   * POST /api/api-keys { name } — create a key; the raw token appears once
   * in this response and can never be retrieved again.
   */
  @Post()
  @HttpCode(201)
  async create(@Body() body: unknown, @Req() req: Request): Promise<{ id: string; token: string }> {
    try {
      const parsed = API_KEY_CREATE_SCHEMA.safeParse(body);
      if (!parsed.success) {
        const firstIssue = parsed.error.issues[0];
        throw new ServiceError(
          'VALIDATION_ERROR',
          `Invalid API key input: ${firstIssue?.message ?? 'unknown error'}`,
        );
      }
      return await this._apiKeys.createApiKey(getUserId(req), parsed.data.name);
    } catch (e) {
      throw errorMapper(e);
    }
  }

  /** DELETE /api/api-keys/:id — revoke (ownership-scoped, postflare 404 path). */
  @Delete(':id')
  @HttpCode(204)
  async revoke(@Param('id') id: string, @Req() req: Request): Promise<void> {
    try {
      const revoked = await this._apiKeys.revoke(getUserId(req), id);
      if (!revoked) {
        throw new ServiceError('NOT_FOUND', `API key ${id} not found`);
      }
    } catch (e) {
      throw errorMapper(e);
    }
  }
}
