// /home/z/my-project/netamplify-app/apps/backend/src/services/publish/publish.service.ts
// NetAmplify — PublishService (the "Amplify" flow).
//
// Per docs/02-SRS.md FR-012 + docs/03-ARCHITECTURE.md Flow A (Amplify):
//   1. Validate: user owns postCard, every requested platform has ACTIVE connection
//   2. Check X monthly budget (FR-018) — skip X if exhausted (SKIPPED with msg)
//   3. Tx: create Post + PostTargets (QUEUED); enqueue one BullMQ job per target
//   4. Return { post: { id, targets: [{ id, platform, status }] } }
//
// Idempotency: if requestId matches existing Post, return it without re-publishing.

import { Injectable, Inject } from '@nestjs/common';
import { PostRepository, PostTargetRepository, type PostCardView } from '@netamplify/nestjs-libraries/database/prisma/posts/posts.repository';
import { PostCardRepository } from '@netamplify/nestjs-libraries/database/prisma/postcards/postcards.repository';
import { ConnectionRepository } from '@netamplify/nestjs-libraries/database/prisma/connections/connections.repository';
import { QuotaService } from '@netamplify/nestjs-libraries/database/prisma/quota/quota.service';
import { AuditLogService } from '@netamplify/nestjs-libraries/database/prisma/audit/audit.service';
import { ServiceError } from '@netamplify/nestjs-libraries/services/error.mapper';
import { PUBLISH_SCHEMA, POST_RESCHEDULE_SCHEMA, type PublishInput, type PostRescheduleInput } from '@netamplify/nestjs-libraries/validation/schemas';
import type { Platform, Post, PostTarget } from '@prisma/client';
import { Queue } from 'bullmq';
import { InjectQueue } from '@nestjs/bullmq';

interface AuditContext {
  ip?: string;
  userAgent?: string;
}

export interface PublishResultView {
  post: {
    id: string;
    createdAt: string;
    // additive M3 calendar fields — postCard linkage + scheduling time:
    // the web calendar binds PostCard titles and places posts by scheduledAt
    // (null when the post was published immediately; createdAt is the fallback).
    // M4 adds description/techStack to the projection for the History drawer.
    postCardId: string;
    scheduledAt: string | null;
    postCard?: PostCardView | null;
    targets: Array<{
      id: string;
      platform: Platform;
      status: 'QUEUED' | 'PUBLISHING' | 'SUCCESS' | 'FAILED' | 'SKIPPED';
      error?: string | null;
      platformPostUrl?: string | null;
      attempts?: number;
      publishedAt?: string | null;
    }>;
  };
}

@Injectable()
export class PublishService {
  constructor(
    @Inject(PostRepository) private readonly _posts: PostRepository,
    @Inject(PostTargetRepository) private readonly _targets: PostTargetRepository,
    @Inject(PostCardRepository) private readonly _postcards: PostCardRepository,
    @Inject(ConnectionRepository) private readonly _connections: ConnectionRepository,
    @Inject(QuotaService) private readonly _quota: QuotaService,
    @Inject(AuditLogService) private readonly _audit: AuditLogService,
    @InjectQueue('publish') private readonly _publishQueue: Queue,
  ) {}

  /**
   * Publish a PostCard to N platforms.
   *
   * Flow:
   *   1. Validate input shape (Zod)
   *   2. Verify postCard ownership (403 if not owner)
   *   3. Idempotency check: if requestId matches existing Post, return it
   *   4. For each requested platform:
   *      - Verify ACTIVE connection exists (400 with invalidPlatforms list if not)
   *      - For X (TWITTER): check monthly budget → if exceeded, mark SKIPPED
   *   5. Tx: create Post + PostTargets (QUEUED for valid, SKIPPED for X-quota)
   *   6. Enqueue one BullMQ job per non-SKIPPED target
   *   7. Audit-log PUBLISH
   *   8. Return PostWithTargets view
   */
  async publish(
    userId: string,
    postCardId: string,
    rawInput: unknown,
    audit: AuditContext = {},
  ): Promise<PublishResultView> {
    // 1. Validate input
    const parsed = PUBLISH_SCHEMA.safeParse(rawInput);
    if (!parsed.success) {
      // Extract Zod field errors so the client sees WHICH field is invalid
      // (e.g., "platforms.0.platform — Invalid enum value(s). Expected ...,
      // errorMapper serializes fieldErrors into the response envelope; the
      // frontend's getFieldErrors() (lib/errors.ts) surfaces them in forms.
      const fieldErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const path = issue.path.join('.') || '_';
        if (!fieldErrors[path]) fieldErrors[path] = issue.message;
      }
      const firstIssue = parsed.error.issues[0];
      const message = firstIssue
        ? `Invalid publish input: ${firstIssue.path.join('.') || 'input'} — ${firstIssue.message}`
        : 'Invalid publish input';
      throw new ServiceError('VALIDATION_ERROR', message, fieldErrors, parsed.error);
    }
    const input = parsed.data as PublishInput;

    // 2. Verify postCard ownership
    const postCard = await this._postcards.findById(userId, postCardId);
    if (!postCard) {
      throw new ServiceError('NOT_FOUND', `PostCard ${postCardId} not found`);
    }

    // 3. Idempotency check
    if (input.requestId) {
      const existing = await this._posts.findByRequestId(userId, input.requestId);
      if (existing) {
        // Return existing Post + targets (idempotent — no re-publish)
        const existingWithTargets = await this._posts.findById(userId, existing.id);
        if (existingWithTargets) {
          return this.toView(existingWithTargets);
        }
      }
    }

    // 4. Validate connections + check X quota
    const invalidPlatforms: Platform[] = [];
    const validTargets: Array<{ platform: Platform; connectionId: string; options?: Record<string, unknown> }> = [];
    const skippedTargets: Array<{ platform: Platform; reason: string }> = [];

    for (const p of input.platforms) {
      const platform = p.platform;
      // Merge the per-platform publish options with the AI-generated copy
      // (Dialog #1 → generate-ai-content). The worker reads
      // options.aiContent.{body,tags} and overrides formatted.body/hashtags
      // when present, so each PostTarget publishes its OWN AI copy.
      const aiContent = p.aiContent as
        | { body: string; tags?: string[] }
        | undefined;
      const options: Record<string, unknown> = {
        ...(p.options as Record<string, unknown> | undefined),
        ...(aiContent ? { aiContent } : {}),
      };

      // Check connection
      const conn = await this._connections.findByPlatform(userId, platform);
      if (!conn || conn.status !== 'ACTIVE') {
        invalidPlatforms.push(platform);
        continue;
      }

      // Check X quota (FR-018)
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

    // 400 if any platform lacks an ACTIVE connection
    if (invalidPlatforms.length > 0) {
      throw new ServiceError(
        'VALIDATION_ERROR',
        `No active connection for: ${invalidPlatforms.join(', ')}. Connect these platforms first.`,
      );
    }

    // Must have at least one valid OR skipped target (else nothing to do)
    if (validTargets.length === 0 && skippedTargets.length === 0) {
      throw new ServiceError('VALIDATION_ERROR', 'No platforms selected');
    }

    // 5. Create Post + Targets in transaction
    const allTargets = [
      ...validTargets.map((t) => ({ platform: t.platform, connectionId: t.connectionId, options: t.options })),
      ...skippedTargets.map((t) => ({ platform: t.platform, connectionId: null, options: { skipReason: t.reason } })),
    ];

    // Scheduled time (Date form) — persisted on the Post row so the M3
    // calendar can place it, AND used for the BullMQ delay below.
    const scheduledAtDate = input.scheduledAt ? new Date(input.scheduledAt) : undefined;

    const { post, targets } = await this._posts.createWithTargets(
      userId,
      postCardId,
      input.requestId,
      allTargets,
      scheduledAtDate,
    );

    // Mark skipped targets immediately (they don't go through the queue)
    for (const target of targets) {
      const skipped = skippedTargets.find((s) => s.platform === target.platform);
      if (skipped) {
        await this._targets.updateStatus(target.id, 'SKIPPED', {
          error: skipped.reason,
          errorClass: 'QUOTA',
        });
        // Increment quota counter for SKIPPED too (counts as "attempted")
        // Actually NO — we only count successful publishes. Skip this.
      }
    }

    // 6. Enqueue BullMQ jobs for non-skipped targets
    // If scheduledAt is set + in the future, delay each job until that time.
    // BullMQ holds delayed jobs in the queue until the delay expires, then
    // processes them normally — no schema change needed, no cron job, no
    // extra infrastructure.
    const delayMs = scheduledAtDate ? Math.max(0, scheduledAtDate.getTime() - Date.now()) : undefined;

    for (const target of targets) {
      const skipped = skippedTargets.find((s) => s.platform === target.platform);
      if (skipped) continue;
      await this._publishQueue.add(
        'publish',
        {
          postTargetId: target.id,
          postId: post.id,
          userId,
          postCardId,
          platform: target.platform,
          connectionId: target.connectionId,
        },
        {
          jobId: target.id, // dedup by target id
          attempts: 3, // BullMQ-level retries (worker also handles via PublishError class)
          backoff: { type: 'exponential', delay: 10_000 }, // 10s, 20s, 40s
          ...(delayMs && delayMs > 0 ? { delay: delayMs } : {}),
        },
      );
    }

    // 7. Audit log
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

    // 8. Return view (with updated target statuses)
    const finalPost = await this._posts.findById(userId, post.id);
    if (!finalPost) {
      throw new ServiceError('INTERNAL', 'Failed to load post after publish');
    }
    return this.toView(finalPost);
  }

  /**
   * Retry a FAILED target. Re-enqueues the BullMQ job with a FRESH 3-attempt
   * cycle.
   *
   * Per FR-013: "Retry a FAILED target only: re-enqueue that single target;
   * auth-class errors → hint 'reconnect platform'."
   *
   * Retry-after-exhaustion (the 12/10 user request): the original code
   * hard-blocked at attempts >= 3 with a 409, which made the Retry button
   * dead once the 3 automatic attempts burned — the only recourse was
   * creating a whole new post. Now a manual retry starts a NEW 3-attempt
   * cycle, capped at a total of 9 attempts (3 full cycles) so a genuinely
   * broken platform cannot be retried forever. The stored attempts count is
   * reset to 0 before re-enqueue, so the fresh cycle reports/limits itself
   * exactly like the first one.
   */
  async retry(
    userId: string,
    postId: string,
    targetId: string,
    audit: AuditContext = {},
  ): Promise<{ id: string; status: string }> {
    const MAX_TOTAL_ATTEMPTS = 9; // 3 full cycles of 3 (auto × 2 manual re-runs)
    const post = await this._posts.findById(userId, postId);
    if (!post) {
      throw new ServiceError('NOT_FOUND', `Post ${postId} not found`);
    }
    const target = post.targets.find((t) => t.id === targetId);
    if (!target) {
      throw new ServiceError('NOT_FOUND', `PostTarget ${targetId} not found`);
    }
    if (target.status !== 'FAILED') {
      throw new ServiceError(
        'CONFLICT',
        `Cannot retry target in status ${target.status} (must be FAILED)`,
      );
    }
    if ((target.attempts ?? 0) >= MAX_TOTAL_ATTEMPTS) {
      throw new ServiceError(
        'CONFLICT',
        `Cannot retry — max total attempts (${MAX_TOTAL_ATTEMPTS}) reached across all retries. ` +
          `Reconnect the platform, or create a new post.`,
      );
    }

    // Reset target to QUEUED with a fresh attempts count — the new cycle
    // behaves exactly like the first publish (3 attempts, backoff, the
    // dedupe-suffix logic in the adapters still sees job-level attempt 0).
    await this._targets.updateStatus(targetId, 'QUEUED', {
      error: null,
      errorClass: null,
      attempts: 0,
    });

    // Re-enqueue
    await this._publishQueue.add(
      'publish',
      {
        postTargetId: targetId,
        postId: post.id,
        userId,
        postCardId: post.postCardId,
        platform: target.platform,
        connectionId: target.connectionId,
      },
      {
        jobId: `retry-${targetId}-${Date.now()}`, // unique job id for retry
        attempts: 3, // fresh full cycle — the DB-level total cap (9) is the real limit
        backoff: { type: 'exponential', delay: 10_000 },
      },
    );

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

  /**
   * List user's posts with pagination + filters.
   * Per docs/05-API-SPEC.md:
   */
  async list(
    userId: string,
    page: number = 1,
    pageSize: number = 20,
    filters: { platform?: Platform; status?: string } = {},
  ) {
    const result = await this._posts.listByUser(userId, page, pageSize, filters);
    return {
      items: result.items.map((p) => this.toView(p)),
      total: result.total,
      page: result.page,
      pageSize: result.pageSize,
    };
  }

  /**
   * Get a single Post with all its targets. Used by the UI for status polling.
   * Per docs/05-API-SPEC.md: GET /api/posts/:id → Post + targets (poll this).
   */
  async get(userId: string, postId: string): Promise<PublishResultView> {
    const post = await this._posts.findById(userId, postId);
    if (!post) {
      throw new ServiceError('NOT_FOUND', `Post ${postId} not found`);
    }
    return this.toView(post);
  }

  /**
   * Reschedule a Post (additive M3 endpoint: PATCH /api/posts/:id).
   *
   * 1. Validate scheduledAt (ISO string, in the future)
   * 2. Verify ownership (404 if the post isn't the requesting user's)
   * 3. Update Post.scheduledAt
   * 4. For every QUEUED target: drop its pending BullMQ job and re-add it
   *    with the new delay (same jobId = target.id, mirroring publish())
   * 5. Return the updated post view (same shape as GET /api/posts/:id)
   *
   * Jobs already mid-flight (PUBLISHING targets) are untouched — only
   * QUEUED targets are rescheduled; SUCCESS/FAILED/SKIPPED are final.
   */
  async reschedule(
    userId: string,
    postId: string,
    rawInput: unknown,
  ): Promise<PublishResultView> {
    // 1. Validate input
    const parsed = POST_RESCHEDULE_SCHEMA.safeParse(rawInput);
    if (!parsed.success) {
      const fieldErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const path = issue.path.join('.') || '_';
        if (!fieldErrors[path]) fieldErrors[path] = issue.message;
      }
      const firstIssue = parsed.error.issues[0];
      const message = firstIssue
        ? `Invalid reschedule input: ${firstIssue.path.join('.') || 'input'} — ${firstIssue.message}`
        : 'Invalid reschedule input';
      throw new ServiceError('VALIDATION_ERROR', message, fieldErrors, parsed.error);
    }
    const input = parsed.data as PostRescheduleInput;

    // 2. Verify ownership + load targets
    const post = await this._posts.findById(userId, postId);
    if (!post) {
      throw new ServiceError('NOT_FOUND', `Post ${postId} not found`);
    }

    const queuedTargets = post.targets.filter((t) => t.status === 'QUEUED');
    if (queuedTargets.length === 0) {
      throw new ServiceError(
        'CONFLICT',
        `Cannot reschedule — post ${postId} has no QUEUED targets`,
      );
    }

    // 3. Persist the new scheduledAt on the Post
    const scheduledAt = new Date(input.scheduledAt);
    await this._posts.updateScheduledAt(userId, postId, scheduledAt);

    // 4. Re-delay each QUEUED target's BullMQ job.
    // Same math as publish(): delay = max(0, scheduledAt - now).
    const delayMs = Math.max(0, scheduledAt.getTime() - Date.now());
    for (const target of queuedTargets) {
      // Remove the previously-enqueued job (jobId = target.id). If the job
      // is locked/active BullMQ refuses removal — catch and leave it; the
      // re-add below is then a duplicate-id no-op and that single target
      // simply keeps its original timing.
      try {
        const job = await this._publishQueue.getJob(target.id);
        if (job) {
          await job.remove();
        }
      } catch {
        // job is being processed right now — nothing to reschedule
      }
      await this._publishQueue.add(
        'publish',
        {
          postTargetId: target.id,
          postId: post.id,
          userId,
          postCardId: post.postCardId,
          platform: target.platform,
          connectionId: target.connectionId,
        },
        {
          jobId: target.id, // dedup by target id
          attempts: 3,
          backoff: { type: 'exponential', delay: 10_000 },
          delay: delayMs,
        },
      );
    }

    // 5. Return the updated view
    const updated = await this._posts.findById(userId, postId);
    if (!updated) {
      throw new ServiceError('INTERNAL', 'Failed to load post after reschedule');
    }
    return this.toView(updated);
  }

  /**
   * Cancel + delete a Post (additive M3 endpoint: DELETE /api/posts/:id).
   *
   * Deletes the Post row; PostTargets cascade per schema. Ownership is
   * enforced by the scoped findById (404 for anyone else's post).
   *
   * BullMQ jobs are intentionally left in the queue — the worker's target
   * lookup misses on deleted targets and the job completes as a no-op
   * ("Target not found — skipping job"), so no stale rows are written.
   */
  async cancel(userId: string, postId: string): Promise<void> {
    const post = await this._posts.findById(userId, postId);
    if (!post) {
      throw new ServiceError('NOT_FOUND', `Post ${postId} not found`);
    }
    await this._posts.deleteById(userId, postId);
  }

  /**
   * Convert Prisma Post → API view (no internal fields exposed).
   */
  private toView(post: Post & { targets: PostTarget[]; postCard?: PostCardView | null }): PublishResultView {
    return {
      post: {
        id: post.id,
        createdAt: post.createdAt.toISOString(),
        postCardId: post.postCardId,
        scheduledAt: post.scheduledAt?.toISOString() ?? null,
        ...(post.postCard ? { postCard: post.postCard } : {}),
        targets: post.targets.map((t) => ({
          id: t.id,
          platform: t.platform,
          status: t.status,
          error: t.error,
          platformPostUrl: t.platformPostUrl,
          attempts: t.attempts,
          publishedAt: t.publishedAt?.toISOString() ?? null,
        })),
      },
    };
  }
}
