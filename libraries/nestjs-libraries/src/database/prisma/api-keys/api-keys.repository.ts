// /home/z/my-project/netamplify-app/libraries/nestjs-libraries/src/database/prisma/api-keys/api-keys.repository.ts
// NetAmplify — ApiKey repository.
//
// Ported from postflare worker/lib/auth.ts (`createApiKey` lines 195-205 +
// `apiKeyUser` lines 175-193) — Cloudflare D1 SQL translated to Prisma.
// Only the SHA-256 hash is stored (`hash UNIQUE`); the raw token is returned
// ONCE at creation and never persisted or logged; `prefix` (first 7 chars)
// is display-only.

import { Injectable, Inject } from '@nestjs/common';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../prisma.service';
import type { ApiKey } from '@prisma/client';

/** Public view of a key row — NEVER includes the hash. */
export interface ApiKeyView {
  id: string;
  name: string;
  prefix: string;
  lastUsedAt: string | null;
  createdAt: string;
}

/** Postflare token shape: `na_` + 24 random bytes, base64url. */
export const API_KEY_PREFIX = 'na_';

/** SHA-256 hex of the raw token (postflare sha256Hex via WebCrypto). */
export function sha256Hex(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

/** base64url of `bytes` random bytes (postflare randomToken, worker/lib/util.ts:8). */
export function randomToken(bytes: number): string {
  return randomBytes(bytes).toString('base64url');
}

@Injectable()
export class ApiKeysRepository {
  constructor(@Inject(PrismaService) private readonly _prisma: PrismaService) {}

  /**
   * Create a key: generate the raw token, store ONLY its hash, return the
   * raw token once (postflare createApiKey). The name is truncated to the
   * schema's VarChar(100).
   */
  async createApiKey(
    userId: string,
    name: string,
  ): Promise<{ id: string; token: string }> {
    const token = `${API_KEY_PREFIX}${randomToken(24)}`;
    const row = await this._prisma.apiKey.create({
      data: {
        userId,
        name: name.slice(0, 100),
        prefix: token.slice(0, 7),
        hash: sha256Hex(token),
      },
      select: { id: true },
    });
    return { id: row.id, token };
  }

  /** The user's keys, newest first — display shape only, no hash. */
  async listByUser(userId: string): Promise<ApiKeyView[]> {
    const rows = await this._prisma.apiKey.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(ApiKeysRepository.toView);
  }

  /**
   * Revoke by id — ownership-scoped. Returns false when the id doesn't
   * belong to the user (postflare DELETE /keys/:id, 404 path).
   */
  async revoke(userId: string, keyId: string): Promise<boolean> {
    const existing = await this._prisma.apiKey.findFirst({
      where: { id: keyId, userId },
      select: { id: true },
    });
    if (!existing) return false;
    await this._prisma.apiKey.delete({ where: { id: keyId } });
    return true;
  }

  /**
   * Resolve a raw `Bearer na_...` token to its owner (postflare apiKeyUser):
   * hash the presented token, look up the unique hash. Stamps lastUsedAt at
   * most once per minute (postflare's write coalescing — avoids a DB write
   * on every request).
   */
  async findUserByToken(
    token: string,
  ): Promise<{ userId: string; keyId: string } | null> {
    const row = await this._prisma.apiKey.findUnique({
      where: { hash: sha256Hex(token) },
      select: { id: true, userId: true, lastUsedAt: true },
    });
    if (!row) return null;

    if (
      !row.lastUsedAt ||
      row.lastUsedAt.getTime() < Date.now() - 60_000
    ) {
      await this._prisma.apiKey
        .update({ where: { id: row.id }, data: { lastUsedAt: new Date() } })
        .catch(() => undefined);
    }
    return { userId: row.userId, keyId: row.id };
  }

  /** Strip the hash — the only safe projection to return over the API. */
  static toView(row: ApiKey): ApiKeyView {
    return {
      id: row.id,
      name: row.name,
      prefix: row.prefix,
      lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
    };
  }
}
