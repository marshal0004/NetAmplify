// /home/z/my-project/netamplify-app/apps/backend/src/services/api-keys/api-key.guard.ts
// NetAmplify — ApiKeyAuthGuard for the public automation API.
//
// Ported from postflare worker/lib/auth.ts `apiKeyUser` (lines 175-193) +
// postiz public.auth.middleware.ts (the "JWT and API-key auth never mix"
// rule: this guard runs ONLY on the /api/public/v1/* tree).
//
// Accepts `Authorization: Bearer na_...` (postflare's `Bearer pf_...`
// pattern, NetAmplify prefix), hashes the presented token, and looks up the
// unique SHA-256 hash. On success, `req.user = { id: <owner userId> }` — the
// same shape JwtAuthGuard produces, so downstream services (PublishService)
// work unchanged and stay user-scoped.

import { CanActivate, ExecutionContext, Injectable, Inject } from '@nestjs/common';
import type { Request } from 'express';
import {
  ApiKeysRepository,
  API_KEY_PREFIX,
} from '@netamplify/nestjs-libraries/database/prisma/api-keys/api-keys.repository';
import { ServiceError } from '@netamplify/nestjs-libraries/services/error.mapper';

@Injectable()
export class ApiKeyAuthGuard implements CanActivate {
  constructor(
    @Inject(ApiKeysRepository) private readonly _apiKeys: ApiKeysRepository,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    const header = req.headers.authorization;
    const match = header?.match(new RegExp(`^Bearer\\s+(${API_KEY_PREFIX}\\S+)$`, 'i'));
    const token = match?.[1];
    if (!token) {
      throw new ServiceError(
        'UNAUTHENTICATED',
        'No API key found — send "Authorization: Bearer na_..." (create one under Settings → API keys)',
      );
    }
    const resolved = await this._apiKeys.findUserByToken(token);
    if (!resolved) {
      throw new ServiceError('UNAUTHENTICATED', 'Invalid API key');
    }
    // Same req.user shape JwtAuthGuard sets — PublishService.getUserId works
    // unchanged, and every query stays scoped to the key's owner.
    (req as Request & { user: unknown }).user = {
      id: resolved.userId,
      apiKeyId: resolved.keyId,
    };
    return true;
  }
}
