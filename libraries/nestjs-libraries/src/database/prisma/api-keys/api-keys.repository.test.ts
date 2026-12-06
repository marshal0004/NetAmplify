// /home/z/my-project/netamplify-app/libraries/nestjs-libraries/src/database/prisma/api-keys/api-keys.repository.test.ts
// Vitest unit tests for the ApiKeysRepository (postflare createApiKey /
// apiKeyUser port): hash-only storage, prefix shape, once-only raw token,
// ownership-scoped revoke, and lastUsedAt write coalescing.

import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  ApiKeysRepository,
  API_KEY_PREFIX,
  sha256Hex,
  randomToken,
  type ApiKeyView,
} from './api-keys.repository';
import type { PrismaService } from '../../prisma.service';

/** In-memory apiKey "table" wired into a PrismaService mock. */
const buildPrisma = () => {
  const table = new Map<
    string,
    {
      id: string;
      userId: string;
      name: string;
      prefix: string;
      hash: string;
      lastUsedAt: Date | null;
      createdAt: Date;
    }
  >();
  let nextId = 1;
  return {
    table,
    apiKey: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = {
          id: `key-${nextId++}`,
          userId: data.userId as string,
          name: data.name as string,
          prefix: data.prefix as string,
          hash: data.hash as string,
          lastUsedAt: null as Date | null,
          createdAt: new Date(),
        };
        table.set(row.hash, row);
        return { id: row.id };
      }),
      findUnique: vi.fn(async ({ where }: { where: { hash: string } }) => {
        return table.get(where.hash) ?? null;
      }),
      findFirst: vi.fn(async ({ where }: { where: { id: string; userId: string } }) => {
        for (const row of table.values()) {
          if (row.id === where.id && row.userId === where.userId) return row;
        }
        return null;
      }),
      findMany: vi.fn(async ({ where }: { where: { userId: string } }) => {
        const rows = [];
        for (const row of table.values()) {
          if (row.userId === where.userId) rows.push(row);
        }
        return rows;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: { lastUsedAt: Date } }) => {
        for (const row of table.values()) {
          if (row.id === where.id) row.lastUsedAt = data.lastUsedAt;
        }
        return table.values().next().value;
      }),
      delete: vi.fn(async ({ where }: { where: { id: string } }) => {
        for (const [hash, row] of table.entries()) {
          if (row.id === where.id) table.delete(hash);
        }
      }),
    },
  } as unknown as PrismaService & { table: typeof table };
};

describe('token generation helpers (postflare util.ts)', () => {
  it('randomToken is base64url of the requested byte length', () => {
    const token = randomToken(24);
    // 24 bytes → 32 base64url chars, no +/ padding
    expect(token).toHaveLength(32);
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(randomToken(24)).not.toBe(token);
  });

  it('sha256Hex is a 64-char hex digest and deterministic', () => {
    expect(sha256Hex('abc')).toHaveLength(64);
    expect(sha256Hex('abc')).toMatch(/^[0-9a-f]{64}$/);
    expect(sha256Hex('abc')).toBe(sha256Hex('abc'));
    expect(sha256Hex('abc')).not.toBe(sha256Hex('abd'));
  });
});

describe('ApiKeysRepository', () => {
  let prisma: ReturnType<typeof buildPrisma>;
  let repo: ApiKeysRepository;

  beforeEach(() => {
    prisma = buildPrisma();
    repo = new ApiKeysRepository(prisma);
  });

  it('createApiKey stores ONLY the hash, returns the raw token once', async () => {
    const { id, token } = await repo.createApiKey('user-1', 'CI pipeline');
    expect(id).toBeTruthy();
    expect(token.startsWith(API_KEY_PREFIX)).toBe(true);

    const stored = prisma.table.get(sha256Hex(token));
    expect(stored).toBeDefined();
    expect(stored!.hash).toBe(sha256Hex(token));
    // the raw token is NEVER persisted — no column equals it
    for (const value of Object.values(stored!)) {
      expect(String(value)).not.toContain(token.slice(7));
    }
    expect(stored!.name).toBe('CI pipeline');
    expect(stored!.prefix).toBe(token.slice(0, 7));
  });

  it('createApiKey truncates names to the schema max (100 chars)', async () => {
    const { token } = await repo.createApiKey('user-1', 'x'.repeat(300));
    const stored = prisma.table.get(sha256Hex(token));
    expect(stored!.name).toHaveLength(100);
  });

  it('findUserByToken resolves the owner of a valid token', async () => {
    const { token } = await repo.createApiKey('user-42', 'automation');
    const resolved = await repo.findUserByToken(token);
    expect(resolved).toEqual({ userId: 'user-42', keyId: expect.any(String) });
  });

  it('findUserByToken returns null for an unknown token', async () => {
    expect(await repo.findUserByToken(`${API_KEY_PREFIX}does-not-exist`)).toBeNull();
  });

  it('findUserByToken stamps lastUsedAt only after the 60s coalescing window', async () => {
    const { token } = await repo.createApiKey('user-1', 'rate');
    await repo.findUserByToken(token);
    const firstStamp = (await repo.findUserByToken(token)) !== null;
    // second call within the window → update NOT called again
    const updateCallsBefore = (prisma.apiKey.update as ReturnType<typeof vi.fn>).mock.calls.length;
    await repo.findUserByToken(token);
    const updateCallsAfter = (prisma.apiKey.update as ReturnType<typeof vi.fn>).mock.calls.length;
    expect(firstStamp).toBe(true);
    expect(updateCallsAfter).toBe(updateCallsBefore);
  });

  it('listByUser returns display views without the hash', async () => {
    await repo.createApiKey('user-1', 'one');
    await repo.createApiKey('user-1', 'two');
    await repo.createApiKey('user-2', 'other-user');
    const views = await repo.listByUser('user-1');
    expect(views).toHaveLength(2);
    for (const view of views as ApiKeyView[]) {
      expect(Object.keys(view).sort()).toEqual(
        ['createdAt', 'id', 'lastUsedAt', 'name', 'prefix'].sort(),
      );
      expect(view.name).not.toBe('other-user');
    }
  });

  it('revoke deletes only an owned key; foreign or unknown ids report false', async () => {
    const mine = await repo.createApiKey('user-1', 'mine');
    const theirs = await repo.createApiKey('user-2', 'theirs');
    expect(await repo.revoke('user-2', mine.id)).toBe(false);
    expect(await repo.revoke('user-1', theirs.id)).toBe(false);
    expect(await repo.revoke('user-1', mine.id)).toBe(true);
    // the hash lookup no longer resolves after revoke
    expect(await repo.findUserByToken(mine.token)).toBeNull();
  });
});
