"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PublishService = void 0;
const tslib_1 = require("tslib");
const common_1 = require("@nestjs/common");
const posts_repository_1 = require("../../../../../libraries/nestjs-libraries/src/database/prisma/posts/posts.repository");
const postcards_repository_1 = require("../../../../../libraries/nestjs-libraries/src/database/prisma/postcards/postcards.repository");
const connections_repository_1 = require("../../../../../libraries/nestjs-libraries/src/database/prisma/connections/connections.repository");
const quota_service_1 = require("../../../../../libraries/nestjs-libraries/src/database/prisma/quota/quota.service");
const audit_service_1 = require("../../../../../libraries/nestjs-libraries/src/database/prisma/audit/audit.service");
const error_mapper_1 = require("../../../../../libraries/nestjs-libraries/src/services/error.mapper");
const schemas_1 = require("../../../../../libraries/nestjs-libraries/src/validation/schemas");
const bullmq_1 = require("bullmq");
const bullmq_2 = require("@nestjs/bullmq");
let PublishService = class PublishService {
    constructor(_posts, _targets, _postcards, _connections, _quota, _audit, _publishQueue) {
        this._posts = _posts;
        this._targets = _targets;
        this._postcards = _postcards;
        this._connections = _connections;
        this._quota = _quota;
        this._audit = _audit;
        this._publishQueue = _publishQueue;
    }
    async publish(userId, postCardId, rawInput, audit = {}) {
        const parsed = schemas_1.PUBLISH_SCHEMA.safeParse(rawInput);
        if (!parsed.success) {
            const fieldErrors = {};
            for (const issue of parsed.error.issues) {
                const path = issue.path.join('.') || '_';
                if (!fieldErrors[path])
                    fieldErrors[path] = issue.message;
            }
            const firstIssue = parsed.error.issues[0];
            const message = firstIssue
                ? `Invalid publish input: ${firstIssue.path.join('.') || 'input'} — ${firstIssue.message}`
                : 'Invalid publish input';
            throw new error_mapper_1.ServiceError('VALIDATION_ERROR', message, fieldErrors, parsed.error);
        }
        const input = parsed.data;
        const postCard = await this._postcards.findById(userId, postCardId);
        if (!postCard) {
            throw new error_mapper_1.ServiceError('NOT_FOUND', `PostCard ${postCardId} not found`);
        }
        if (input.requestId) {
            const existing = await this._posts.findByRequestId(userId, input.requestId);
            if (existing) {
                const existingWithTargets = await this._posts.findById(userId, existing.id);
                if (existingWithTargets) {
                    return this.toView(existingWithTargets);
                }
            }
        }
        const invalidPlatforms = [];
        const validTargets = [];
        const skippedTargets = [];
        for (const p of input.platforms) {
            const platform = p.platform;
            const aiContent = p.aiContent;
            const options = Object.assign(Object.assign({}, p.options), (aiContent ? { aiContent } : {}));
            const conn = await this._connections.findByPlatform(userId, platform);
            if (!conn || conn.status !== 'ACTIVE') {
                invalidPlatforms.push(platform);
                continue;
            }
            if (platform === 'TWITTER') {
                const exceeded = await this._quota.wouldExceedBudget(platform);
                if (exceeded) {
                    skippedTargets.push({
                        platform,
                        reason: 'X quota for this month is used — other platforms unaffected.',
                    });
                    continue;
                }
            }
            validTargets.push({ platform, connectionId: conn.id, options });
        }
        if (invalidPlatforms.length > 0) {
            throw new error_mapper_1.ServiceError('VALIDATION_ERROR', `No active connection for: ${invalidPlatforms.join(', ')}. Connect these platforms first.`);
        }
        if (validTargets.length === 0 && skippedTargets.length === 0) {
            throw new error_mapper_1.ServiceError('VALIDATION_ERROR', 'No platforms selected');
        }
        const allTargets = [
            ...validTargets.map((t) => ({ platform: t.platform, connectionId: t.connectionId, options: t.options })),
            ...skippedTargets.map((t) => ({ platform: t.platform, connectionId: null, options: { skipReason: t.reason } })),
        ];
        const scheduledAtDate = input.scheduledAt ? new Date(input.scheduledAt) : undefined;
        const { post, targets } = await this._posts.createWithTargets(userId, postCardId, input.requestId, allTargets, scheduledAtDate);
        for (const target of targets) {
            const skipped = skippedTargets.find((s) => s.platform === target.platform);
            if (skipped) {
                await this._targets.updateStatus(target.id, 'SKIPPED', {
                    error: skipped.reason,
                    errorClass: 'QUOTA',
                });
            }
        }
        const delayMs = scheduledAtDate ? Math.max(0, scheduledAtDate.getTime() - Date.now()) : undefined;
        for (const target of targets) {
            const skipped = skippedTargets.find((s) => s.platform === target.platform);
            if (skipped)
                continue;
            await this._publishQueue.add('publish', {
                postTargetId: target.id,
                postId: post.id,
                userId,
                postCardId,
                platform: target.platform,
                connectionId: target.connectionId,
            }, Object.assign({ jobId: target.id, attempts: 3, backoff: { type: 'exponential', delay: 10000 } }, (delayMs && delayMs > 0 ? { delay: delayMs } : {})));
        }
        await this._audit.log({
            userId,
            action: 'PUBLISH',
            ip: audit.ip,
            userAgent: audit.userAgent,
            metadata: {
                postCardId,
                postId: post.id,
                platforms: input.platforms.map((p) => p.platform),
                requestId: input.requestId,
            },
        });
        const finalPost = await this._posts.findById(userId, post.id);
        if (!finalPost) {
            throw new error_mapper_1.ServiceError('INTERNAL', 'Failed to load post after publish');
        }
        return this.toView(finalPost);
    }
    async retry(userId, postId, targetId, audit = {}) {
        var _a;
        const MAX_TOTAL_ATTEMPTS = 9;
        const post = await this._posts.findById(userId, postId);
        if (!post) {
            throw new error_mapper_1.ServiceError('NOT_FOUND', `Post ${postId} not found`);
        }
        const target = post.targets.find((t) => t.id === targetId);
        if (!target) {
            throw new error_mapper_1.ServiceError('NOT_FOUND', `PostTarget ${targetId} not found`);
        }
        if (target.status !== 'FAILED') {
            throw new error_mapper_1.ServiceError('CONFLICT', `Cannot retry target in status ${target.status} (must be FAILED)`);
        }
        if (((_a = target.attempts) !== null && _a !== void 0 ? _a : 0) >= MAX_TOTAL_ATTEMPTS) {
            throw new error_mapper_1.ServiceError('CONFLICT', `Cannot retry — max total attempts (${MAX_TOTAL_ATTEMPTS}) reached across all retries. ` +
                `Reconnect the platform, or create a new post.`);
        }
        await this._targets.updateStatus(targetId, 'QUEUED', {
            error: null,
            errorClass: null,
            attempts: 0,
        });
        await this._publishQueue.add('publish', {
            postTargetId: targetId,
            postId: post.id,
            userId,
            postCardId: post.postCardId,
            platform: target.platform,
            connectionId: target.connectionId,
        }, {
            jobId: `retry-${targetId}-${Date.now()}`,
            attempts: 3,
            backoff: { type: 'exponential', delay: 10000 },
        });
        await this._audit.log({
            userId,
            action: 'RETRY',
            platform: target.platform,
            ip: audit.ip,
            userAgent: audit.userAgent,
            metadata: { postId, targetId },
        });
        return { id: targetId, status: 'QUEUED' };
    }
    async list(userId, page = 1, pageSize = 20, filters = {}) {
        const result = await this._posts.listByUser(userId, page, pageSize, filters);
        return {
            items: result.items.map((p) => this.toView(p)),
            total: result.total,
            page: result.page,
            pageSize: result.pageSize,
        };
    }
    async get(userId, postId) {
        const post = await this._posts.findById(userId, postId);
        if (!post) {
            throw new error_mapper_1.ServiceError('NOT_FOUND', `Post ${postId} not found`);
        }
        return this.toView(post);
    }
    async reschedule(userId, postId, rawInput) {
        const parsed = schemas_1.POST_RESCHEDULE_SCHEMA.safeParse(rawInput);
        if (!parsed.success) {
            const fieldErrors = {};
            for (const issue of parsed.error.issues) {
                const path = issue.path.join('.') || '_';
                if (!fieldErrors[path])
                    fieldErrors[path] = issue.message;
            }
            const firstIssue = parsed.error.issues[0];
            const message = firstIssue
                ? `Invalid reschedule input: ${firstIssue.path.join('.') || 'input'} — ${firstIssue.message}`
                : 'Invalid reschedule input';
            throw new error_mapper_1.ServiceError('VALIDATION_ERROR', message, fieldErrors, parsed.error);
        }
        const input = parsed.data;
        const post = await this._posts.findById(userId, postId);
        if (!post) {
            throw new error_mapper_1.ServiceError('NOT_FOUND', `Post ${postId} not found`);
        }
        const queuedTargets = post.targets.filter((t) => t.status === 'QUEUED');
        if (queuedTargets.length === 0) {
            throw new error_mapper_1.ServiceError('CONFLICT', `Cannot reschedule — post ${postId} has no QUEUED targets`);
        }
        const scheduledAt = new Date(input.scheduledAt);
        await this._posts.updateScheduledAt(userId, postId, scheduledAt);
        const delayMs = Math.max(0, scheduledAt.getTime() - Date.now());
        for (const target of queuedTargets) {
            try {
                const job = await this._publishQueue.getJob(target.id);
                if (job) {
                    await job.remove();
                }
            }
            catch (_a) {
            }
            await this._publishQueue.add('publish', {
                postTargetId: target.id,
                postId: post.id,
                userId,
                postCardId: post.postCardId,
                platform: target.platform,
                connectionId: target.connectionId,
            }, {
                jobId: target.id,
                attempts: 3,
                backoff: { type: 'exponential', delay: 10000 },
                delay: delayMs,
            });
        }
        const updated = await this._posts.findById(userId, postId);
        if (!updated) {
            throw new error_mapper_1.ServiceError('INTERNAL', 'Failed to load post after reschedule');
        }
        return this.toView(updated);
    }
    async cancel(userId, postId) {
        const post = await this._posts.findById(userId, postId);
        if (!post) {
            throw new error_mapper_1.ServiceError('NOT_FOUND', `Post ${postId} not found`);
        }
        await this._posts.deleteById(userId, postId);
    }
    toView(post) {
        var _a, _b;
        return {
            post: Object.assign(Object.assign({ id: post.id, createdAt: post.createdAt.toISOString(), postCardId: post.postCardId, scheduledAt: (_b = (_a = post.scheduledAt) === null || _a === void 0 ? void 0 : _a.toISOString()) !== null && _b !== void 0 ? _b : null }, (post.postCard ? { postCard: post.postCard } : {})), { targets: post.targets.map((t) => {
                    var _a, _b;
                    return ({
                        id: t.id,
                        platform: t.platform,
                        status: t.status,
                        error: t.error,
                        platformPostUrl: t.platformPostUrl,
                        attempts: t.attempts,
                        publishedAt: (_b = (_a = t.publishedAt) === null || _a === void 0 ? void 0 : _a.toISOString()) !== null && _b !== void 0 ? _b : null,
                    });
                }) }),
        };
    }
};
exports.PublishService = PublishService;
exports.PublishService = PublishService = tslib_1.__decorate([
    (0, common_1.Injectable)(),
    tslib_1.__param(0, (0, common_1.Inject)(posts_repository_1.PostRepository)),
    tslib_1.__param(1, (0, common_1.Inject)(posts_repository_1.PostTargetRepository)),
    tslib_1.__param(2, (0, common_1.Inject)(postcards_repository_1.PostCardRepository)),
    tslib_1.__param(3, (0, common_1.Inject)(connections_repository_1.ConnectionRepository)),
    tslib_1.__param(4, (0, common_1.Inject)(quota_service_1.QuotaService)),
    tslib_1.__param(5, (0, common_1.Inject)(audit_service_1.AuditLogService)),
    tslib_1.__param(6, (0, bullmq_2.InjectQueue)('publish')),
    tslib_1.__metadata("design:paramtypes", [posts_repository_1.PostRepository,
        posts_repository_1.PostTargetRepository,
        postcards_repository_1.PostCardRepository,
        connections_repository_1.ConnectionRepository,
        quota_service_1.QuotaService,
        audit_service_1.AuditLogService,
        bullmq_1.Queue])
], PublishService);
//# sourceMappingURL=publish.service.js.map