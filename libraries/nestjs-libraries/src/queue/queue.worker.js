"use strict";
var PublishWorker_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.PublishWorker = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const bullmq_1 = require("bullmq");
const bullmq_2 = require("bullmq");
const bullmq_3 = require("@nestjs/bullmq");
const prisma_service_1 = require("../database/prisma/prisma.service");
const posts_repository_1 = require("../database/prisma/posts/posts.repository");
const postcards_repository_1 = require("../database/prisma/postcards/postcards.repository");
const connections_repository_1 = require("../database/prisma/connections/connections.repository");
const quota_service_1 = require("../database/prisma/quota/quota.service");
const audit_service_1 = require("../database/prisma/audit/audit.service");
const notifications_service_1 = require("../database/prisma/notifications/notifications.service");
const token_vault_1 = require("../services/vault/token-vault");
const registry_1 = require("../platforms/registry");
const adapter_interface_1 = require("../platforms/adapter.interface");
const publish_outcome_1 = require("../platforms/publish-outcome");
const format_engine_1 = require("../format-engine");
const redis_service_1 = require("../redis/redis.service");
let PublishWorker = PublishWorker_1 = class PublishWorker {
    constructor(_prisma, _targets, _postcards, _connections, _quota, _audit, _vault, _adapters, _notifications, _publishQueue) {
        this._prisma = _prisma;
        this._targets = _targets;
        this._postcards = _postcards;
        this._connections = _connections;
        this._quota = _quota;
        this._audit = _audit;
        this._vault = _vault;
        this._adapters = _adapters;
        this._notifications = _notifications;
        this._publishQueue = _publishQueue;
        this.logger = new common_1.Logger(PublishWorker_1.name);
        this.worker = null;
    }
    onModuleInit() {
        if (process.env.DISABLE_WORKERS === 'true') {
            this.logger.warn('Workers disabled via DISABLE_WORKERS=true');
            return;
        }
        this.startWorker();
    }
    onModuleDestroy() {
        var _a;
        void ((_a = this.worker) === null || _a === void 0 ? void 0 : _a.close());
    }
    startWorker() {
        this.worker = new bullmq_1.Worker('publish', async (job) => this.processJob(job), {
            connection: redis_service_1.ioRedis,
            concurrency: 5,
        });
        this.worker.on('completed', (job) => {
            const rv = job.returnvalue;
            if (rv === null || rv === void 0 ? void 0 : rv.success) {
                this.logger.log(`Job ${job.id} completed — publish SUCCEEDED for target ${job.data.postTargetId}`);
            }
            else if (rv === null || rv === void 0 ? void 0 : rv.skipped) {
                this.logger.log(`Job ${job.id} finished — target ${job.data.postTargetId} skipped (${rv.success ? 'already terminal' : 'see PublishFailed log above'})`);
            }
            else {
                this.logger.warn(`Job ${job.id} finished — publish FAILED for target ${job.data.postTargetId} (see PublishFailed log above for the error)`);
            }
        });
        this.worker.on('failed', (job, err) => {
            var _a, _b, _c, _d;
            const targetId = job === null || job === void 0 ? void 0 : job.data.postTargetId;
            const platform = job === null || job === void 0 ? void 0 : job.data.platform;
            const postCardId = job === null || job === void 0 ? void 0 : job.data.postCardId;
            const userId = job === null || job === void 0 ? void 0 : job.data.userId;
            const attemptsMade = (_a = job === null || job === void 0 ? void 0 : job.attemptsMade) !== null && _a !== void 0 ? _a : 0;
            const maxAttempts = (_c = (_b = job === null || job === void 0 ? void 0 : job.opts) === null || _b === void 0 ? void 0 : _b.attempts) !== null && _c !== void 0 ? _c : 1;
            const isFinal = attemptsMade >= maxAttempts;
            const errorClass = err instanceof adapter_interface_1.PublishError ? err.errorClass : 'UNKNOWN';
            this.logger.error(`Job ${job === null || job === void 0 ? void 0 : job.id} failed for target ${targetId} postCard ${postCardId} ` +
                `platform ${platform} attempt ${attemptsMade}/${maxAttempts}` +
                `${isFinal ? ' (FINAL)' : ' (will retry)'} errorClass=${errorClass}: ${err.message}`);
            if (isFinal && targetId) {
                void this._targets
                    .updateStatus(targetId, 'FAILED', {
                    error: `${platform !== null && platform !== void 0 ? platform : 'unknown'} publish failed after ${attemptsMade} attempts: ${err.message}`,
                    errorClass,
                })
                    .catch((markErr) => this.logger.error(`Failed to mark target ${targetId} as FAILED after final retry: ${markErr}`));
                if (userId) {
                    void ((_d = this._notifications) === null || _d === void 0 ? void 0 : _d.inAppNotification(userId, `We couldn't post to ${platform}`, `We couldn't post to ${platform}: ${err.message}`.slice(0, 500), true, 'fail').catch((notifyErr) => this.logger.warn(`Failed notification for ${targetId}: ${notifyErr}`)));
                }
            }
        });
        this.logger.log('Publish worker started (concurrency=5)');
    }
    async processJob(job) {
        var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o;
        const { postTargetId, postId, userId, postCardId, platform, connectionId } = job.data;
        const target = await this._targets.findById(postId, postTargetId);
        if (!target) {
            this.logger.warn(`Target ${postTargetId} not found — skipping job`);
            return { success: false, skipped: true };
        }
        if (target.status === 'SUCCESS' || target.status === 'SKIPPED') {
            this.logger.log(`Target ${postTargetId} already ${target.status} — skipping`);
            return { success: true, skipped: true };
        }
        await this._targets.markPublishing(postTargetId);
        const postCard = await this._postcards.findById(userId, postCardId);
        if (!postCard) {
            await this._targets.updateStatus(postTargetId, 'FAILED', {
                error: 'PostCard no longer exists',
                errorClass: 'VALIDATION',
            });
            return { success: false };
        }
        if (!connectionId) {
            await this._targets.updateStatus(postTargetId, 'SKIPPED', {
                error: 'Connection removed before execution',
                errorClass: 'AUTH',
            });
            return { success: false, skipped: true };
        }
        const conn = await this._connections.findByPlatform(userId, platform);
        if (!conn || conn.status !== 'ACTIVE') {
            await this._targets.updateStatus(postTargetId, 'FAILED', {
                error: `Connection is ${(_a = conn === null || conn === void 0 ? void 0 : conn.status) !== null && _a !== void 0 ? _a : 'missing'} — reconnect ${platform}`,
                errorClass: 'AUTH',
            });
            return { success: false };
        }
        const creds = this._vault.decrypt(conn.credentialsCipher);
        const formatInput = {
            title: postCard.title,
            summary: postCard.summary,
            description: postCard.description,
            techStack: postCard.techStack,
            repoUrl: (_b = postCard.repoUrl) !== null && _b !== void 0 ? _b : undefined,
            liveUrl: (_c = postCard.liveUrl) !== null && _c !== void 0 ? _c : undefined,
            imageUrl: (_d = postCard.imageUrl) !== null && _d !== void 0 ? _d : undefined,
            mediaUrls: (_e = postCard.mediaUrls) !== null && _e !== void 0 ? _e : undefined,
        };
        const targetOptions = ((_f = target.options) !== null && _f !== void 0 ? _f : {});
        const formatted = (0, format_engine_1.formatForPlatform)(platform, formatInput, null, targetOptions);
        const aiContent = targetOptions.aiContent;
        if (aiContent && typeof aiContent.body === 'string' && aiContent.body.trim()) {
            formatted.body = aiContent.body;
            if (typeof aiContent.title === 'string' &&
                aiContent.title.trim() &&
                formatted.title !== undefined) {
                formatted.title = aiContent.title.trim();
            }
            if (Array.isArray(aiContent.tags)) {
                formatted.hashtags = aiContent.tags
                    .map((t) => String(t).trim().replace(/^#/, ''))
                    .filter(Boolean);
            }
        }
        const adapter = this._adapters.get(platform);
        try {
            let publishCreds = creds;
            if (adapter.refreshCredentials) {
                const refreshed = await adapter.refreshCredentials(creds);
                if (refreshed !== creds) {
                    const newCipher = this._vault.encrypt(refreshed);
                    await this._connections.updateCredentials(userId, platform, newCipher);
                    publishCreds = refreshed;
                    this.logger.log(`Refreshed ${platform} credentials for target ${postTargetId} before publish`);
                }
            }
            const publishOptions = Object.assign({}, (formatted.options || {}));
            if (platform === 'TWITTER_COOKIE') {
                publishOptions.__xAttempt = job.attemptsMade;
            }
            const result = await adapter.publish(publishCreds, {
                title: formatted.title,
                body: formatted.body,
                url: formatted.url,
                hashtags: formatted.hashtags,
                options: publishOptions,
            });
            await this._targets.markSuccess(postTargetId, result.url, result.id);
            await this._connections.touchUsed(userId, platform);
            if (platform === 'TWITTER') {
                await this._quota.increment(platform);
            }
            await this._audit.log({
                userId,
                action: 'PUBLISH',
                platform,
                metadata: { postTargetId, platformPostUrl: result.url },
            });
            void ((_g = this._notifications) === null || _g === void 0 ? void 0 : _g.inAppNotification(userId, `Your post has been published on ${platform}`, `Your post has been published on ${platform}: ${result.url}`, true, 'success').catch((notifyErr) => this.logger.warn(`Success notification failed for ${postTargetId}: ${notifyErr}`)));
            return { success: true };
        }
        catch (e) {
            const errorClass = e instanceof adapter_interface_1.PublishError ? e.errorClass : 'UNKNOWN';
            const errMsg = e instanceof Error ? e.message : String(e);
            const attemptsMade = (_h = job.attemptsMade) !== null && _h !== void 0 ? _h : 0;
            const maxAttempts = (_k = (_j = job.opts) === null || _j === void 0 ? void 0 : _j.attempts) !== null && _k !== void 0 ? _k : 1;
            this.logger.error(`PublishFailed target=${postTargetId} postCard=${postCardId} platform=${platform} ` +
                `attempt=${attemptsMade + 1}/${maxAttempts} ` +
                `errorClass=${errorClass}: ${errMsg}`);
            const outcome = (0, publish_outcome_1.classifyPublishError)(e, {
                attempt: attemptsMade,
                maxAttempts,
            });
            if (outcome.ok === true) {
                return { success: true };
            }
            if (outcome.action === 'stale') {
                this.logger.warn(`Target ${postTargetId} stale — abandoning attempt`);
                return { success: false, skipped: true };
            }
            if (outcome.action === 'retry') {
                if (outcome.retryAfterSeconds !== undefined &&
                    attemptsMade + 1 < maxAttempts &&
                    this._publishQueue) {
                    this.logger.warn(`Target ${postTargetId} rate-limited — retrying in ${outcome.retryAfterSeconds}s (platform Retry-After)`);
                    await this._targets.updateStatus(postTargetId, 'QUEUED', {
                        error: `${platform} rate-limited — retrying in ${outcome.retryAfterSeconds}s`,
                        errorClass: 'RATE',
                    });
                    await this._publishQueue.add('publish', job.data, {
                        jobId: `${postTargetId}-retryafter-${attemptsMade + 1}`,
                        attempts: maxAttempts - (attemptsMade + 1),
                        backoff: { type: 'exponential', delay: 10000 },
                        delay: outcome.retryAfterSeconds * 1000,
                    });
                    return { success: false, skipped: true };
                }
                throw e;
            }
            switch (outcome.errorClass) {
                case 'AUTH':
                    await this._connections.markRevoked(userId, platform);
                    await this._targets.updateStatus(postTargetId, 'FAILED', {
                        error: `${platform} connection revoked: ${outcome.message} — reconnect this platform`,
                        errorClass: 'AUTH',
                    });
                    await this._audit.log({
                        userId,
                        action: 'TOKEN_FAIL',
                        platform,
                        metadata: { postTargetId, message: outcome.message },
                    });
                    void ((_l = this._notifications) === null || _l === void 0 ? void 0 : _l.inAppNotification(userId, `Reconnect ${platform}`, `We couldn't post to ${platform} because its connection was revoked: ${outcome.message}`.slice(0, 500), true, 'info').catch((notifyErr) => this.logger.warn(`Reconnect notification failed for ${postTargetId}: ${notifyErr}`)));
                    return { success: false };
                case 'VALIDATION':
                    await this._targets.updateStatus(postTargetId, 'FAILED', {
                        error: `${platform} rejected: ${outcome.message}`,
                        errorClass: 'VALIDATION',
                    });
                    void ((_m = this._notifications) === null || _m === void 0 ? void 0 : _m.inAppNotification(userId, `We couldn't post to ${platform}`, `We couldn't post to ${platform} — the platform rejected the content: ${outcome.message}`.slice(0, 500), true, 'fail').catch((notifyErr) => this.logger.warn(`Failure notification failed for ${postTargetId}: ${notifyErr}`)));
                    return { success: false };
                case 'QUOTA':
                    await this._targets.updateStatus(postTargetId, 'SKIPPED', {
                        error: `${platform} quota exhausted: ${outcome.message}`,
                        errorClass: 'QUOTA',
                    });
                    return { success: false, skipped: true };
                default: {
                    await this._targets.updateStatus(postTargetId, 'FAILED', {
                        error: `${platform} publish failed: ${outcome.message}`,
                        errorClass: outcome.errorClass,
                    });
                    void ((_o = this._notifications) === null || _o === void 0 ? void 0 : _o.inAppNotification(userId, `We couldn't post to ${platform}`, `We couldn't post to ${platform}: ${outcome.message}`.slice(0, 500), true, 'fail').catch((notifyErr) => this.logger.warn(`Failure notification failed for ${postTargetId}: ${notifyErr}`)));
                    return { success: false };
                }
            }
        }
    }
};
exports.PublishWorker = PublishWorker;
exports.PublishWorker = PublishWorker = PublishWorker_1 = tslib_1.__decorate([
    (0, common_1.Injectable)(),
    tslib_1.__param(0, (0, common_1.Inject)(prisma_service_1.PrismaService)),
    tslib_1.__param(1, (0, common_1.Inject)(posts_repository_1.PostTargetRepository)),
    tslib_1.__param(2, (0, common_1.Inject)(postcards_repository_1.PostCardRepository)),
    tslib_1.__param(3, (0, common_1.Inject)(connections_repository_1.ConnectionRepository)),
    tslib_1.__param(4, (0, common_1.Inject)(quota_service_1.QuotaService)),
    tslib_1.__param(5, (0, common_1.Inject)(audit_service_1.AuditLogService)),
    tslib_1.__param(6, (0, common_1.Inject)(token_vault_1.TokenVault)),
    tslib_1.__param(7, (0, common_1.Inject)(registry_1.AdapterRegistry)),
    tslib_1.__param(8, (0, common_1.Optional)()),
    tslib_1.__param(8, (0, common_1.Inject)(notifications_service_1.NotificationsService)),
    tslib_1.__param(9, (0, common_1.Optional)()),
    tslib_1.__param(9, (0, bullmq_3.InjectQueue)('publish')),
    tslib_1.__metadata("design:paramtypes", [prisma_service_1.PrismaService,
        posts_repository_1.PostTargetRepository,
        postcards_repository_1.PostCardRepository,
        connections_repository_1.ConnectionRepository,
        quota_service_1.QuotaService,
        audit_service_1.AuditLogService,
        token_vault_1.TokenVault,
        registry_1.AdapterRegistry,
        notifications_service_1.NotificationsService,
        bullmq_2.Queue])
], PublishWorker);
//# sourceMappingURL=queue.worker.js.map