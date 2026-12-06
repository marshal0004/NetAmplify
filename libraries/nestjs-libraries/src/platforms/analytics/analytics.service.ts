// /home/z/my-project/netamplify-app/libraries/nestjs-libraries/src/platforms/analytics/analytics.service.ts
// NetAmplify — Per-post engagement analytics.
//
// Ported from postflare worker/lib/metrics.ts + the provider postMetrics
// functions (worker/providers/x.ts postMetrics lines 496-524 pattern) and
// the capability flags (worker/providers/registry.ts lines 72-76).
// Adapted to NetAmplify: metrics are fetched on demand (POST
// /api/analytics/refresh, postflare's manual refresh endpoint) and stored
// denormalized on PostTarget.metrics / metricsAt (postflare posts.metrics /
// metrics_at). The scheduled checkpoint crawler (postflare CHECKPOINTS +
// cron) is NOT ported — NetAmplify has no cron worker process; the on-demand
// refresh + 60s cooldown covers the drawer/summary UX without it.
//
// Real fetchers ship for the platforms whose APIs NetAmplify's stored
// credentials can actually query:
//   - DEVTO   — GET /api/articles/:id (api-key header) → page views, reactions, comments
//   - BLUESKY — app.bsky.feed.getPosts (accessJwt + did) → likes, reposts, replies, quotes
// Every other platform reports `not_supported` honestly (postflare
// MetricsUnavailableError("not_supported") semantics) — no fake numbers.

import { Injectable, Inject, Logger } from '@nestjs/common';
import { PrismaService } from '../../database/prisma/prisma.service';
import { TokenVault } from '../../services/vault/token-vault';
import { PublishError } from '../adapter.interface';
import type { Platform } from '@prisma/client';

/** One metric bundle (postflare MetricValues — flat numbers + optional extra). */
export interface MetricValues {
  [key: string]: number | undefined;
}

/** Capability info per platform (postflare registry.ts analytics flags). */
export interface PlatformAnalyticsCapability {
  platform: Platform;
  /** true when NetAmplify can fetch this platform's per-post metrics. */
  post: boolean;
  /** Metric names returned (postflare metrics.post array). */
  metrics: string[];
}

const DEVTO_API_BASE = 'https://dev.to/api';
const BLUESKY_PDS_BASE = 'https://bsky.social/xrpc';

/** Postflare REFRESH_COOLDOWN (worker/routes/analytics.ts line 47). */
const REFRESH_COOLDOWN_MS = 60_000;

/**
 * Capability registry — the honest per-platform answer to "what metrics can
 * NetAmplify fetch?" (postflare analytics capability flags).
 */
export const ANALYTICS_CAPABILITIES: Record<string, PlatformAnalyticsCapability> = {
  DEVTO: { platform: 'DEVTO', post: true, metrics: ['views', 'reactions', 'comments'] },
  BLUESKY: { platform: 'BLUESKY', post: true, metrics: ['likes', 'reposts', 'replies', 'quotes'] },
  // All other platforms: no queryable metrics API with NetAmplify's stored
  // credentials (X-cookie mode has no API token; Telegram bot API does not
  // expose view counts; Discord/LinkedIn/Threads/Facebook/YouTube post
  // insights need OAuth scopes NetAmplify does not request).
  DISCORD: { platform: 'DISCORD', post: false, metrics: [] },
  TELEGRAM: { platform: 'TELEGRAM', post: false, metrics: [] },
  TWITTER: { platform: 'TWITTER', post: false, metrics: [] },
  TWITTER_COOKIE: { platform: 'TWITTER_COOKIE', post: false, metrics: [] },
  LINKEDIN: { platform: 'LINKEDIN', post: false, metrics: [] },
  FACEBOOK: { platform: 'FACEBOOK', post: false, metrics: [] },
  INSTAGRAM: { platform: 'INSTAGRAM', post: false, metrics: [] },
  YOUTUBE: { platform: 'YOUTUBE', post: false, metrics: [] },
  THREADS: { platform: 'THREADS', post: false, metrics: [] },
  MASTODON: { platform: 'MASTODON', post: false, metrics: [] },
  WORDPRESS: { platform: 'WORDPRESS', post: false, metrics: [] },
  HASHNODE: { platform: 'HASHNODE', post: false, metrics: [] },
};

/** Error shape for "this platform has no fetchable metrics" (postflare MetricsUnavailableError). */
export class MetricsUnavailableError extends Error {
  constructor(
    public readonly platform: Platform,
    public readonly reason: 'not_supported',
  ) {
    super(`Metrics are not available for ${platform} (${reason})`);
    this.name = 'MetricsUnavailableError';
  }
}

@Injectable()
export class AnalyticsService {
  private readonly logger = new Logger(AnalyticsService.name);

  constructor(
    @Inject(PrismaService) private readonly _prisma: PrismaService,
    @Inject(TokenVault) private readonly _vault: TokenVault,
  ) {}

  /**
   * Fetch Dev.to article metrics — GET /api/articles/:id with the stored
   * api-key (postflare x.ts postMetrics pattern: one GET, map the fields).
   */
  async fetchDevtoPostMetrics(
    apiKey: string,
    platformPostId: string,
  ): Promise<MetricValues> {
    const resp = await fetch(`${DEVTO_API_BASE}/articles/${encodeURIComponent(platformPostId)}`, {
      method: 'GET',
      headers: { 'api-key': apiKey },
    });
    if (resp.status === 401) {
      throw new PublishError('AUTH', 'Dev.to API key invalid — reconnect the platform');
    }
    if (resp.status === 404) {
      throw new PublishError('VALIDATION', 'Dev.to article not found (deleted?)');
    }
    if (resp.status === 429) {
      throw new PublishError('RATE', 'Dev.to rate-limited the metrics fetch');
    }
    if (!resp.ok) {
      throw new PublishError(
        'NETWORK',
        `Dev.to metrics fetch failed (${resp.status})`,
      );
    }
    const data = (await resp.json()) as {
      page_views_count?: number;
      public_reactions_count?: number;
      positive_reactions_count?: number;
      comments_count?: number;
    };
    // Dev.to names: page_views_count / positive_reactions_count / comments_count.
    const out: MetricValues = {};
    if (typeof data.page_views_count === 'number') out.views = data.page_views_count;
    const reactions = data.public_reactions_count ?? data.positive_reactions_count;
    if (typeof reactions === 'number') out.reactions = reactions;
    if (typeof data.comments_count === 'number') out.comments = data.comments_count;
    return out;
  }

  /**
   * Fetch Bluesky post metrics — app.bsky.feed.getPosts for the record URI
   * reconstructed from the stored DID + platformPostId (record key).
   */
  async fetchBlueskyPostMetrics(
    accessJwt: string,
    did: string,
    recordKey: string,
  ): Promise<MetricValues> {
    const uri = `at://${did}/app.bsky.feed.post/${encodeURIComponent(recordKey)}`;
    const resp = await fetch(
      `${BLUESKY_PDS_BASE}/app.bsky.feed.getPosts?uris=${encodeURIComponent(uri)}`,
      { method: 'GET', headers: { Authorization: `Bearer ${accessJwt}` } },
    );
    if (resp.status === 401) {
      throw new PublishError('AUTH', 'Bluesky access token invalid — reconnect the platform');
    }
    if (resp.status === 429) {
      throw new PublishError('RATE', 'Bluesky rate-limited the metrics fetch');
    }
    if (!resp.ok) {
      throw new PublishError(
        'NETWORK',
        `Bluesky metrics fetch failed (${resp.status})`,
      );
    }
    const data = (await resp.json()) as {
      posts?: Array<{
        uri: string;
        likeCount?: number;
        repostCount?: number;
        replyCount?: number;
        quoteCount?: number;
      }>;
    };
    const post = data.posts?.[0];
    // Post not found (deleted / blocked) → empty bundle, not an error
    // (postflare x.ts: "Posts X does not return → null").
    if (!post) return {};
    const out: MetricValues = {};
    if (typeof post.likeCount === 'number') out.likes = post.likeCount;
    if (typeof post.repostCount === 'number') out.reposts = post.repostCount;
    if (typeof post.replyCount === 'number') out.replies = post.replyCount;
    if (typeof post.quoteCount === 'number') out.quotes = post.quoteCount;
    return out;
  }

  /**
   * Per-platform dispatch (postflare provider.postMetrics lookup).
   * Loads + decrypts the target's connection credentials and calls the
   * platform's fetcher. Throws MetricsUnavailableError for platforms without
   * a fetcher; PublishError subclasses for auth/rate/network problems.
   */
  async fetchTargetMetrics(
    userId: string,
    platform: Platform,
    connectionId: string | null,
    platformPostId: string,
  ): Promise<MetricValues> {
    const capability = ANALYTICS_CAPABILITIES[platform];
    if (!capability?.post) {
      throw new MetricsUnavailableError(platform, 'not_supported');
    }
    if (!connectionId || !platformPostId) {
      throw new MetricsUnavailableError(platform, 'not_supported');
    }
    const conn = await this._prisma.connection.findFirst({
      where: { id: connectionId, userId, status: 'ACTIVE' },
      select: { credentialsCipher: true },
    });
    if (!conn) {
      throw new PublishError('AUTH', `${platform} connection is missing or revoked`);
    }
    const creds = this._vault.decrypt(conn.credentialsCipher) as Record<string, unknown>;

    switch (platform) {
      case 'DEVTO': {
        const apiKey = creds.apiKey;
        if (typeof apiKey !== 'string' || !apiKey) {
          throw new PublishError('AUTH', 'Dev.to API key missing from credentials');
        }
        return this.fetchDevtoPostMetrics(apiKey, platformPostId);
      }
      case 'BLUESKY': {
        const accessJwt = creds.accessJwt;
        const did = creds.did;
        if (typeof accessJwt !== 'string' || !accessJwt || typeof did !== 'string' || !did) {
          throw new PublishError('AUTH', 'Bluesky session missing from credentials');
        }
        return this.fetchBlueskyPostMetrics(accessJwt, did, platformPostId);
      }
      default:
        throw new MetricsUnavailableError(platform, 'not_supported');
    }
  }

  /**
   * Refresh metrics for every SUCCESS target of one post that has a fetcher
   * (postflare refreshPostMetrics). Honors the 60s cooldown; partial failures
   * per target are reported, never thrown wholesale.
   */
  async refreshPostMetrics(
    userId: string,
    postId: string,
  ): Promise<{
    refreshed: Array<{ targetId: string; platform: string; metrics: MetricValues }>;
    skipped: Array<{ targetId: string; platform: string; reason: string }>;
  }> {
    const post = await this._prisma.post.findFirst({
      where: { id: postId, userId },
      include: { targets: true },
    });
    if (!post) {
      throw new PublishError('VALIDATION', `Post ${postId} not found`);
    }

    const refreshed: Array<{ targetId: string; platform: string; metrics: MetricValues }> = [];
    const skipped: Array<{ targetId: string; platform: string; reason: string }> = [];

    for (const target of post.targets) {
      if (target.status !== 'SUCCESS' || !target.platformPostId) {
        skipped.push({
          targetId: target.id,
          platform: target.platform,
          reason: target.status !== 'SUCCESS' ? `target is ${target.status}` : 'no platform post id',
        });
        continue;
      }
      if (
        target.metricsAt &&
        Date.now() - target.metricsAt.getTime() < REFRESH_COOLDOWN_MS
      ) {
        skipped.push({
          targetId: target.id,
          platform: target.platform,
          reason: 'refreshed less than 60s ago (cooldown)',
        });
        continue;
      }
      try {
        const metrics = await this.fetchTargetMetrics(
          userId,
          target.platform,
          target.connectionId,
          target.platformPostId,
        );
        await this._prisma.postTarget.update({
          where: { id: target.id },
          data: { metrics: metrics as object, metricsAt: new Date() },
        });
        refreshed.push({ targetId: target.id, platform: target.platform, metrics });
      } catch (err) {
        const message =
          err instanceof MetricsUnavailableError
            ? `${target.platform}: metrics not supported`
            : err instanceof Error
              ? `${target.platform}: ${err.message}`
              : String(err);
        skipped.push({ targetId: target.id, platform: target.platform, reason: message });
        this.logger.warn(`Metrics refresh skipped target ${target.id}: ${message}`);
      }
    }

    return { refreshed, skipped };
  }

  /**
   * Stored metrics of one post's targets (postflare GET /posts/:id/metrics).
   */
  async getPostMetrics(
    userId: string,
    postId: string,
  ): Promise<{
    postId: string;
    targets: Array<{
      targetId: string;
      platform: string;
      metrics: MetricValues | null;
      metricsAt: string | null;
      platformPostUrl: string | null;
    }>;
  }> {
    const post = await this._prisma.post.findFirst({
      where: { id: postId, userId },
      include: { targets: true },
    });
    if (!post) {
      throw new PublishError('VALIDATION', `Post ${postId} not found`);
    }
    return {
      postId: post.id,
      targets: post.targets.map((t) => ({
        targetId: t.id,
        platform: t.platform,
        metrics: (t.metrics as MetricValues | null) ?? null,
        metricsAt: t.metricsAt?.toISOString() ?? null,
        platformPostUrl: t.platformPostUrl,
      })),
    };
  }

  /**
   * Summary over a time range (postflare GET /analytics/summary, adapted to
   * NetAmplify's publish data): publish counts by platform + status, and the
   * engagement totals summed from stored PostTarget metrics.
   * `from`/`to` are ISO strings; invalid values are a caller (schema) error.
   */
  async getSummary(
    userId: string,
    range: { from: Date; to: Date },
  ): Promise<{
    from: string;
    to: string;
    totals: { posts: number; success: number; failed: number; skipped: number; engagements: number };
    byPlatform: Array<{ platform: string; success: number; failed: number; engagements: number }>;
  }> {
    const targets = await this._prisma.postTarget.findMany({
      where: {
        post: { userId },
        publishedAt: { gte: range.from, lte: range.to },
      },
      select: {
        platform: true,
        status: true,
        metrics: true,
      },
    });

    const byPlatform = new Map<string, { success: number; failed: number; skipped: number; engagements: number }>();
    let totals = { posts: 0, success: 0, failed: 0, skipped: 0, engagements: 0 };

    for (const t of targets) {
      const entry = byPlatform.get(t.platform) ?? { success: 0, failed: 0, skipped: 0, engagements: 0 };
      totals.posts += 1;
      if (t.status === 'SUCCESS') {
        totals.success += 1;
        entry.success += 1;
      } else if (t.status === 'FAILED') {
        totals.failed += 1;
        entry.failed += 1;
      } else if (t.status === 'SKIPPED') {
        totals.skipped += 1;
        entry.skipped += 0;
      }
      // Engagement = sum of every numeric metric value (postflare totals
      // semantics: engagements = views+likes+reposts+... per stored bundle).
      const metrics = (t.metrics as MetricValues | null) ?? null;
      if (metrics && t.status === 'SUCCESS') {
        for (const value of Object.values(metrics)) {
          if (typeof value === 'number' && Number.isFinite(value)) {
            totals.engagements += value;
            entry.engagements += value;
          }
        }
      }
      byPlatform.set(t.platform, entry);
    }

    return {
      from: range.from.toISOString(),
      to: range.to.toISOString(),
      totals,
      byPlatform: Array.from(byPlatform.entries())
        .map(([platform, v]) => ({ platform, success: v.success, failed: v.failed, engagements: v.engagements }))
        .sort((a, b) => b.engagements - a.engagements || b.success - a.success),
    };
  }
}
