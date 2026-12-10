"use strict";
var AnalyticsService_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.AnalyticsService = exports.MetricsUnavailableError = exports.ANALYTICS_CAPABILITIES = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const prisma_service_1 = require("../../database/prisma/prisma.service");
const token_vault_1 = require("../../services/vault/token-vault");
const adapter_interface_1 = require("../adapter.interface");
const DEVTO_API_BASE = 'https://dev.to/api';
const BLUESKY_PDS_BASE = 'https://bsky.social/xrpc';
const REFRESH_COOLDOWN_MS = 60000;
exports.ANALYTICS_CAPABILITIES = {
    DEVTO: { platform: 'DEVTO', post: true, metrics: ['views', 'reactions', 'comments'] },
    BLUESKY: { platform: 'BLUESKY', post: true, metrics: ['likes', 'reposts', 'replies', 'quotes'] },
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
class MetricsUnavailableError extends Error {
    constructor(platform, reason) {
        super(`Metrics are not available for ${platform} (${reason})`);
        this.platform = platform;
        this.reason = reason;
        this.name = 'MetricsUnavailableError';
    }
}
exports.MetricsUnavailableError = MetricsUnavailableError;
let AnalyticsService = AnalyticsService_1 = class AnalyticsService {
    constructor(_prisma, _vault) {
        this._prisma = _prisma;
        this._vault = _vault;
        this.logger = new common_1.Logger(AnalyticsService_1.name);
    }
    async fetchDevtoPostMetrics(apiKey, platformPostId) {
        var _a;
        const resp = await fetch(`${DEVTO_API_BASE}/articles/${encodeURIComponent(platformPostId)}`, {
            method: 'GET',
            headers: { 'api-key': apiKey },
        });
        if (resp.status === 401) {
            throw new adapter_interface_1.PublishError('AUTH', 'Dev.to API key invalid — reconnect the platform');
        }
        if (resp.status === 404) {
            throw new adapter_interface_1.PublishError('VALIDATION', 'Dev.to article not found (deleted?)');
        }
        if (resp.status === 429) {
            throw new adapter_interface_1.PublishError('RATE', 'Dev.to rate-limited the metrics fetch');
        }
        if (!resp.ok) {
            throw new adapter_interface_1.PublishError('NETWORK', `Dev.to metrics fetch failed (${resp.status})`);
        }
        const data = (await resp.json());
        const out = {};
        if (typeof data.page_views_count === 'number')
            out.views = data.page_views_count;
        const reactions = (_a = data.public_reactions_count) !== null && _a !== void 0 ? _a : data.positive_reactions_count;
        if (typeof reactions === 'number')
            out.reactions = reactions;
        if (typeof data.comments_count === 'number')
            out.comments = data.comments_count;
        return out;
    }
    async fetchBlueskyPostMetrics(accessJwt, did, recordKey) {
        var _a;
        const uri = `at://${did}/app.bsky.feed.post/${encodeURIComponent(recordKey)}`;
        const resp = await fetch(`${BLUESKY_PDS_BASE}/app.bsky.feed.getPosts?uris=${encodeURIComponent(uri)}`, { method: 'GET', headers: { Authorization: `Bearer ${accessJwt}` } });
        if (resp.status === 401) {
            throw new adapter_interface_1.PublishError('AUTH', 'Bluesky access token invalid — reconnect the platform');
        }
        if (resp.status === 429) {
            throw new adapter_interface_1.PublishError('RATE', 'Bluesky rate-limited the metrics fetch');
        }
        if (!resp.ok) {
            throw new adapter_interface_1.PublishError('NETWORK', `Bluesky metrics fetch failed (${resp.status})`);
        }
        const data = (await resp.json());
        const post = (_a = data.posts) === null || _a === void 0 ? void 0 : _a[0];
        if (!post)
            return {};
        const out = {};
        if (typeof post.likeCount === 'number')
            out.likes = post.likeCount;
        if (typeof post.repostCount === 'number')
            out.reposts = post.repostCount;
        if (typeof post.replyCount === 'number')
            out.replies = post.replyCount;
        if (typeof post.quoteCount === 'number')
            out.quotes = post.quoteCount;
        return out;
    }
    async fetchTargetMetrics(userId, platform, connectionId, platformPostId) {
        const capability = exports.ANALYTICS_CAPABILITIES[platform];
        if (!(capability === null || capability === void 0 ? void 0 : capability.post)) {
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
            throw new adapter_interface_1.PublishError('AUTH', `${platform} connection is missing or revoked`);
        }
        const creds = this._vault.decrypt(conn.credentialsCipher);
        switch (platform) {
            case 'DEVTO': {
                const apiKey = creds.apiKey;
                if (typeof apiKey !== 'string' || !apiKey) {
                    throw new adapter_interface_1.PublishError('AUTH', 'Dev.to API key missing from credentials');
                }
                return this.fetchDevtoPostMetrics(apiKey, platformPostId);
            }
            case 'BLUESKY': {
                const accessJwt = creds.accessJwt;
                const did = creds.did;
                if (typeof accessJwt !== 'string' || !accessJwt || typeof did !== 'string' || !did) {
                    throw new adapter_interface_1.PublishError('AUTH', 'Bluesky session missing from credentials');
                }
                return this.fetchBlueskyPostMetrics(accessJwt, did, platformPostId);
            }
            default:
                throw new MetricsUnavailableError(platform, 'not_supported');
        }
    }
    async refreshPostMetrics(userId, postId) {
        const post = await this._prisma.post.findFirst({
            where: { id: postId, userId },
            include: { targets: true },
        });
        if (!post) {
            throw new adapter_interface_1.PublishError('VALIDATION', `Post ${postId} not found`);
        }
        const refreshed = [];
        const skipped = [];
        for (const target of post.targets) {
            if (target.status !== 'SUCCESS' || !target.platformPostId) {
                skipped.push({
                    targetId: target.id,
                    platform: target.platform,
                    reason: target.status !== 'SUCCESS' ? `target is ${target.status}` : 'no platform post id',
                });
                continue;
            }
            if (target.metricsAt &&
                Date.now() - target.metricsAt.getTime() < REFRESH_COOLDOWN_MS) {
                skipped.push({
                    targetId: target.id,
                    platform: target.platform,
                    reason: 'refreshed less than 60s ago (cooldown)',
                });
                continue;
            }
            try {
                const metrics = await this.fetchTargetMetrics(userId, target.platform, target.connectionId, target.platformPostId);
                await this._prisma.postTarget.update({
                    where: { id: target.id },
                    data: { metrics: metrics, metricsAt: new Date() },
                });
                refreshed.push({ targetId: target.id, platform: target.platform, metrics });
            }
            catch (err) {
                const message = err instanceof MetricsUnavailableError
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
    async getPostMetrics(userId, postId) {
        const post = await this._prisma.post.findFirst({
            where: { id: postId, userId },
            include: { targets: true },
        });
        if (!post) {
            throw new adapter_interface_1.PublishError('VALIDATION', `Post ${postId} not found`);
        }
        return {
            postId: post.id,
            targets: post.targets.map((t) => {
                var _a, _b, _c;
                return ({
                    targetId: t.id,
                    platform: t.platform,
                    metrics: (_a = t.metrics) !== null && _a !== void 0 ? _a : null,
                    metricsAt: (_c = (_b = t.metricsAt) === null || _b === void 0 ? void 0 : _b.toISOString()) !== null && _c !== void 0 ? _c : null,
                    platformPostUrl: t.platformPostUrl,
                });
            }),
        };
    }
    async getSummary(userId, range) {
        var _a, _b;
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
        const byPlatform = new Map();
        let totals = { posts: 0, success: 0, failed: 0, skipped: 0, engagements: 0 };
        for (const t of targets) {
            const entry = (_a = byPlatform.get(t.platform)) !== null && _a !== void 0 ? _a : { success: 0, failed: 0, skipped: 0, engagements: 0 };
            totals.posts += 1;
            if (t.status === 'SUCCESS') {
                totals.success += 1;
                entry.success += 1;
            }
            else if (t.status === 'FAILED') {
                totals.failed += 1;
                entry.failed += 1;
            }
            else if (t.status === 'SKIPPED') {
                totals.skipped += 1;
                entry.skipped += 0;
            }
            const metrics = (_b = t.metrics) !== null && _b !== void 0 ? _b : null;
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
};
exports.AnalyticsService = AnalyticsService;
exports.AnalyticsService = AnalyticsService = AnalyticsService_1 = tslib_1.__decorate([
    (0, common_1.Injectable)(),
    tslib_1.__param(0, (0, common_1.Inject)(prisma_service_1.PrismaService)),
    tslib_1.__param(1, (0, common_1.Inject)(token_vault_1.TokenVault)),
    tslib_1.__metadata("design:paramtypes", [prisma_service_1.PrismaService,
        token_vault_1.TokenVault])
], AnalyticsService);
//# sourceMappingURL=analytics.service.js.map