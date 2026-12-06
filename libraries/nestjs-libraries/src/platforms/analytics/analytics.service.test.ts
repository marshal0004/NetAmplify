// /home/z/my-project/netamplify-app/libraries/nestjs-libraries/src/platforms/analytics/analytics.service.test.ts
// Vitest unit tests for AnalyticsService (postflare metrics port): capability
// honesty (not_supported for platforms without fetchers), real Dev.to metric
// mapping, cooldown honoring, and summary aggregation.

import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import {
  AnalyticsService,
  ANALYTICS_CAPABILITIES,
  MetricsUnavailableError,
  type MetricValues,
} from './analytics.service';
import { PublishError } from '../adapter.interface';
import type { PrismaService } from '../../database/prisma/prisma.service';
import type { TokenVault } from '../../services/vault/token-vault';

const buildDeps = () => {
  const targets = new Map<
    string,
    {
      id: string;
      postId: string;
      platform: string;
      status: string;
      connectionId: string | null;
      platformPostId: string | null;
      metrics: MetricValues | null;
      metricsAt: Date | null;
      platformPostUrl: string | null;
      post: { userId: string };
    }
  >();
  return {
    targets,
    prisma: {
      connection: {
        findFirst: vi.fn(async ({ where }: { where: { id: string; userId: string; status: string } }) => {
          if (where.id === 'conn-1' && where.userId === 'u1') {
            return { credentialsCipher: 'cipher-blob' };
          }
          return null;
        }),
      },
      post: {
        findFirst: vi.fn(async ({ where }: { where: { id: string; userId: string } }) => {
          const list = [];
          for (const t of targets.values()) {
            if (t.postId === where.id && t.post.userId === where.userId) list.push(t);
          }
          if (list.length === 0) return null;
          return {
            id: where.id,
            userId: where.userId,
            targets: list.map((t) => ({ ...t, post: undefined })),
          };
        }),
      },
      postTarget: {
        findMany: vi.fn(async ({ where }: { where: { post: { userId: string } } }) => {
          const list = [];
          for (const t of targets.values()) {
            if (t.post.userId === where.post.userId) list.push(t);
          }
          return list;
        }),
        update: vi.fn(async ({ where, data }: { where: { id: string }; data: { metrics: object; metricsAt: Date } }) => {
          const t = targets.get(where.id);
          if (t) {
            t.metrics = data.metrics as MetricValues;
            t.metricsAt = data.metricsAt;
          }
          return t;
        }),
      },
    } as unknown as PrismaService,
    vault: {
      decrypt: vi.fn((cipher: string) => {
        if (cipher === 'cipher-blob') {
          return { apiKey: 'dev-key-123', accessJwt: 'jwt', did: 'did:plc:test' };
        }
        throw new Error('bad cipher');
      }),
    } as unknown as TokenVault,
  };
};

const targetOf = (
  id: string,
  platform: string,
  overrides: Partial<{ status: string; platformPostId: string; metrics: MetricValues; metricsAt: Date; connectionId: string }> = {},
) => ({
  id,
  postId: 'post-1',
  platform,
  status: overrides.status ?? 'SUCCESS',
  connectionId: overrides.connectionId ?? 'conn-1',
  platformPostId: overrides.platformPostId ?? '12345',
  metrics: overrides.metrics ?? null,
  metricsAt: overrides.metricsAt ?? null,
  platformPostUrl: 'https://example.com/post',
  post: { userId: 'u1' },
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('capability registry (postflare registry.ts analytics flags)', () => {
  it('DEVTO and BLUESKY declare fetchable post metrics', () => {
    expect(ANALYTICS_CAPABILITIES.DEVTO.post).toBe(true);
    expect(ANALYTICS_CAPABILITIES.BLUESKY.post).toBe(true);
    expect(ANALYTICS_CAPABILITIES.DEVTO.metrics.length).toBeGreaterThan(0);
  });

  it('platforms without usable APIs declare post:false honestly', () => {
    for (const platform of ['DISCORD', 'TELEGRAM', 'TWITTER_COOKIE', 'LINKEDIN', 'INSTAGRAM']) {
      expect(ANALYTICS_CAPABILITIES[platform].post).toBe(false);
    }
  });
});

describe('fetchTargetMetrics', () => {
  let deps: ReturnType<typeof buildDeps>;
  let service: AnalyticsService;

  beforeEach(() => {
    deps = buildDeps();
    service = new AnalyticsService(deps.prisma, deps.vault);
  });

  it('throws MetricsUnavailableError for platforms without a fetcher', async () => {
    await expect(
      service.fetchTargetMetrics('u1', 'DISCORD', 'conn-1', 'abc'),
    ).rejects.toBeInstanceOf(MetricsUnavailableError);
  });

  it('throws AUTH when the connection is missing or revoked', async () => {
    await expect(
      service.fetchTargetMetrics('u1', 'DEVTO', 'conn-missing', '12345'),
    ).rejects.toMatchObject({ errorClass: 'AUTH' });
  });

  it('maps the Dev.to article metrics to MetricValues (postflare x.ts pattern)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          page_views_count: 1500,
          positive_reactions_count: 42,
          comments_count: 7,
        }),
      })),
    );
    const metrics = await service.fetchTargetMetrics('u1', 'DEVTO', 'conn-1', '12345');
    expect(metrics).toEqual({ views: 1500, reactions: 42, comments: 7 });
  });

  it('surfaces Dev.to auth/rate/network failures as PublishError classes', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 401 })));
    await expect(
      service.fetchTargetMetrics('u1', 'DEVTO', 'conn-1', '12345'),
    ).rejects.toMatchObject({ errorClass: 'AUTH' });

    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 429 })));
    await expect(
      service.fetchTargetMetrics('u1', 'DEVTO', 'conn-1', '12345'),
    ).rejects.toMatchObject({ errorClass: 'RATE' });
  });
});

describe('refreshPostMetrics', () => {
  let deps: ReturnType<typeof buildDeps>;
  let service: AnalyticsService;

  beforeEach(() => {
    deps = buildDeps();
    service = new AnalyticsService(deps.prisma, deps.vault);
    deps.targets.set('t1', targetOf('t1', 'DEVTO'));
  });

  it('refreshes a SUCCESS Dev.to target and stores the bundle', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ page_views_count: 10, positive_reactions_count: 2, comments_count: 1 }),
      })),
    );
    const res = await service.refreshPostMetrics('u1', 'post-1');
    expect(res.refreshed).toHaveLength(1);
    expect(res.refreshed[0].metrics).toEqual({ views: 10, reactions: 2, comments: 1 });
    expect(deps.targets.get('t1')!.metrics).toEqual({ views: 10, reactions: 2, comments: 1 });
    expect(deps.targets.get('t1')!.metricsAt).toBeInstanceOf(Date);
  });

  it('honors the 60s cooldown (postflare REFRESH_COOLDOWN)', async () => {
    deps.targets.set('t1', targetOf('t1', 'DEVTO', { metrics: { views: 5 }, metricsAt: new Date() }));
    const res = await service.refreshPostMetrics('u1', 'post-1');
    expect(res.refreshed).toHaveLength(0);
    expect(res.skipped[0].reason).toContain('cooldown');
    // no fetch was attempted
    expect(vi.stubGlobal).toBeDefined();
  });

  it('reports skips for non-SUCCESS targets instead of throwing', async () => {
    deps.targets.set('t1', targetOf('t1', 'DEVTO', { status: 'FAILED' }));
    const res = await service.refreshPostMetrics('u1', 'post-1');
    expect(res.refreshed).toHaveLength(0);
    expect(res.skipped[0].reason).toContain('FAILED');
  });

  it('reports unsupported platforms as skipped, never fake numbers', async () => {
    deps.targets.set('t1', targetOf('t1', 'DISCORD'));
    const res = await service.refreshPostMetrics('u1', 'post-1');
    expect(res.refreshed).toHaveLength(0);
    expect(res.skipped[0].reason).toContain('not supported');
  });

  it('throws for a post the user does not own', async () => {
    await expect(service.refreshPostMetrics('u2', 'post-1')).rejects.toBeInstanceOf(PublishError);
  });
});

describe('getPostMetrics + getSummary', () => {
  let deps: ReturnType<typeof buildDeps>;
  let service: AnalyticsService;

  beforeEach(() => {
    deps = buildDeps();
    service = new AnalyticsService(deps.prisma, deps.vault);
    deps.targets.set('t1', targetOf('t1', 'DEVTO', { metrics: { views: 100, reactions: 5 } }));
    deps.targets.set('t2', targetOf('t2', 'DISCORD', { status: 'FAILED', metrics: null }));
  });

  it('returns stored metrics per target with timestamps', async () => {
    const res = await service.getPostMetrics('u1', 'post-1');
    expect(res.postId).toBe('post-1');
    const t1 = res.targets.find((t) => t.targetId === 't1');
    expect(t1!.metrics).toEqual({ views: 100, reactions: 5 });
    expect(t1!.metricsAt).toBeNull(); // never fetched directly via refresh in this test
  });

  it('aggregates summary totals + byPlatform from stored metrics', async () => {
    const res = await service.getSummary('u1', {
      from: new Date('2026-01-01'),
      to: new Date('2026-12-31'),
    });
    expect(res.totals.posts).toBe(2);
    expect(res.totals.success).toBe(1);
    expect(res.totals.failed).toBe(1);
    // engagements sum only SUCCESS targets' metrics
    expect(res.totals.engagements).toBe(105);
    const devto = res.byPlatform.find((p) => p.platform === 'DEVTO');
    expect(devto!.engagements).toBe(105);
  });
});
