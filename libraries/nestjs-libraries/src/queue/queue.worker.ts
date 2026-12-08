// /home/z/my-project/netamplify-app/libraries/nestjs-libraries/src/queue/queue.worker.ts
// NetAmplify — Publish worker (BullMQ processor).
//
// Picks up 'publish' jobs, runs the full publish flow:
//   1. Load PostTarget
//   2. Load + decrypt Connection credentials (via TokenVault)
//   3. Format PostCard via Format Engine (pure)
//   4. Call adapter.publish()
//   5. On success: mark target SUCCESS + permalink; touch connection.lastUsedAt
//   6. On AUTH failure: mark Connection REVOKED + target FAILED with reconnect hint
//   7. On RATE failure: BullMQ auto-retries with exponential backoff
//   8. On VALIDATION failure: mark target FAILED with platform message
//   9. On NETWORK failure: BullMQ auto-retries
//   10. On QUOTA failure: mark target SKIPPED with explanation
//
// Per docs/03-ARCHITECTURE.md "Failure Classification":
//   AUTH (401/403/invalid token) → Connection REVOKED, target FAILED, reconnect hint
//   RATE (429/limits) → backoff retry (up to 3), then FAILED with "try later"
//   VALIDATION (platform rejected content) → FAILED, surface platform message
//   NETWORK/5xx → backoff retry
//   QUOTA (X budget) → SKIPPED with explanation

import { Injectable, OnModuleInit, OnModuleDestroy, Logger, Inject, Optional } from '@nestjs/common';
import { Worker, type Job } from 'bullmq';
import { Queue } from 'bullmq';
import { InjectQueue } from '@nestjs/bullmq';
import { PrismaService } from '../database/prisma/prisma.service';
import { PostTargetRepository } from '../database/prisma/posts/posts.repository';
import { PostCardRepository } from '../database/prisma/postcards/postcards.repository';
import { ConnectionRepository } from '../database/prisma/connections/connections.repository';
import { QuotaService } from '../database/prisma/quota/quota.service';
import { AuditLogService } from '../database/prisma/audit/audit.service';
import { NotificationsService } from '../database/prisma/notifications/notifications.service';
import { TokenVault } from '../services/vault/token-vault';
import { AdapterRegistry } from '../platforms/registry';
import { PublishError, type AdapterCredentials } from '../platforms/adapter.interface';
import {
  classifyPublishError,
  type PublishOutcome,
} from '../platforms/publish-outcome';
import { formatForPlatform, type FormatEnginePostCard } from '../format-engine';
import { ioRedis } from '../redis/redis.service';
import type { Platform } from '@prisma/client';

interface PublishJobData {
  postTargetId: string;
  postId: string;
  userId: string;
  postCardId: string;
  platform: Platform;
  connectionId: string | null;
}

@Injectable()
export class PublishWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PublishWorker.name);
  private worker: Worker | null = null;

  constructor(
    @Inject(PrismaService) private readonly _prisma: PrismaService,
    @Inject(PostTargetRepository) private readonly _targets: PostTargetRepository,
    @Inject(PostCardRepository) private readonly _postcards: PostCardRepository,
    @Inject(ConnectionRepository) private readonly _connections: ConnectionRepository,
    @Inject(QuotaService) private readonly _quota: QuotaService,
    @Inject(AuditLogService) private readonly _audit: AuditLogService,
    @Inject(TokenVault) private readonly _vault: TokenVault,
    @Inject(AdapterRegistry) private readonly _adapters: AdapterRegistry,
    @Optional() @Inject(NotificationsService) private readonly _notifications?: NotificationsService,
    @Optional() @InjectQueue('publish') private readonly _publishQueue?: Queue,
  ) {}

  onModuleInit() {
    // Don't auto-start the worker in test mode (avoids Redis dependency)
    if (process.env.DISABLE_WORKERS === 'true') {
      this.logger.warn('Workers disabled via DISABLE_WORKERS=true');
      return;
    }
    this.startWorker();
  }

  onModuleDestroy() {
    void this.worker?.close();
  }

  private startWorker() {
    this.worker = new Worker(
      'publish',
      async (job: Job<PublishJobData>) => this.processJob(job),
      {
        connection: ioRedis as never,
        concurrency: 5, // 5 concurrent publishes across all platforms
      },
    );
    this.worker.on('completed', (job) => {
      // processJob returns { success: true } only when the publish actually
      // succeeded. For AUTH/VALIDATION/QUOTA failures, it catches the error,
      // marks the target FAILED, and returns { success: false } — the job
      // "completes" (BullMQ doesn't see a throw) but the publish failed.
      // Log accordingly so the backend log isn't misleading ("completed" on a
      // failed publish confused users into thinking the post went through).
      const rv = job.returnvalue as { success?: boolean; skipped?: boolean } | undefined;
      if (rv?.success) {
        this.logger.log(`Job ${job.id} completed — publish SUCCEEDED for target ${job.data.postTargetId}`);
      } else if (rv?.skipped) {
        this.logger.log(`Job ${job.id} finished — target ${job.data.postTargetId} skipped (${rv.success ? 'already terminal' : 'see PublishFailed log above'})`);
      } else {
        this.logger.warn(`Job ${job.id} finished — publish FAILED for target ${job.data.postTargetId} (see PublishFailed log above for the error)`);
      }
    });
    this.worker.on('failed', (job, err) => {
      const targetId = job?.data.postTargetId;
      const platform = job?.data.platform;
      const postCardId = job?.data.postCardId;
      const userId = job?.data.userId;
      const attemptsMade = job?.attemptsMade ?? 0;
      const maxAttempts = job?.opts?.attempts ?? 1;
      const isFinal = attemptsMade >= maxAttempts;
      // Classify the BullMQ-level failure for BOTH the log line and the
      // terminal PostTarget write — previously this path hard-coded
      // errorClass 'NETWORK' even for RATE errors, mislabeling the row the
      // PostDrawer shows.
      const errorClass =
        err instanceof PublishError ? err.errorClass : 'UNKNOWN';
      this.logger.error(
        `Job ${job?.id} failed for target ${targetId} postCard ${postCardId} ` +
          `platform ${platform} attempt ${attemptsMade}/${maxAttempts}` +
          `${isFinal ? ' (FINAL)' : ' (will retry)'} errorClass=${errorClass}: ${err.message}`,
      );
      // RC-5: when BullMQ exhausts all retries on a RATE/NETWORK error,
      // processJob's catch rethrows (to trigger retry) but never marks the
      // target FAILED — so PostTarget.status stays PUBLISHING forever (the
      // dangling "stuck publishing" state the user saw for Instagram + Bluesky).
      // Recover it here on the FINAL failed attempt. Fire-and-forget (void)
      // because the failed-event handler must stay synchronous for BullMQ.
      if (isFinal && targetId) {
        void this._targets
          .updateStatus(targetId, 'FAILED', {
            error: `${platform ?? 'unknown'} publish failed after ${attemptsMade} attempts: ${err.message}`,
            errorClass,
          })
          .catch((markErr) =>
            this.logger.error(
              `Failed to mark target ${targetId} as FAILED after final retry: ${markErr}`,
            ),
          );
        // postiz inAppNotification on the terminal failure (type 'fail').
        if (userId) {
          void this._notifications
            ?.inAppNotification(
              userId,
              `We couldn't post to ${platform}`,
              `We couldn't post to ${platform}: ${err.message}`.slice(0, 500),
              true,
              'fail',
            )
            .catch((notifyErr) =>
              this.logger.warn(`Failed notification for ${targetId}: ${notifyErr}`),
            );
        }
      }
    });
    this.logger.log('Publish worker started (concurrency=5)');
  }

  /**
   * Process one publish job. Throws on retryable errors (BullMQ auto-retries);
   * marks FAILED on permanent errors.
   */
  async processJob(job: Job<PublishJobData>): Promise<{ success: boolean; skipped?: boolean }> {
    const { postTargetId, postId, userId, postCardId, platform, connectionId } = job.data;

    // 1. Load target (skip if already terminal)
    const target = await this._targets.findById(postId, postTargetId);
    if (!target) {
      this.logger.warn(`Target ${postTargetId} not found — skipping job`);
      return { success: false, skipped: true };
    }
    if (target.status === 'SUCCESS' || target.status === 'SKIPPED') {
      this.logger.log(`Target ${postTargetId} already ${target.status} — skipping`);
      return { success: true, skipped: true };
    }

    // 2. Mark PUBLISHING
    await this._targets.markPublishing(postTargetId);

    // 3. Load PostCard (403 if not owner — shouldn't happen since publish validated)
    const postCard = await this._postcards.findById(userId, postCardId);
    if (!postCard) {
      await this._targets.updateStatus(postTargetId, 'FAILED', {
        error: 'PostCard no longer exists',
        errorClass: 'VALIDATION',
      });
      return { success: false };
    }

    // 4. Load + decrypt Connection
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
        error: `Connection is ${conn?.status ?? 'missing'} — reconnect ${platform}`,
        errorClass: 'AUTH',
      });
      return { success: false };
    }
    const creds = this._vault.decrypt(conn.credentialsCipher) as Record<string, unknown>;

    // 5. Format via Format Engine
    const formatInput: FormatEnginePostCard = {
      title: postCard.title,
      summary: postCard.summary,
      description: postCard.description,
      techStack: postCard.techStack,
      repoUrl: postCard.repoUrl ?? undefined,
      liveUrl: postCard.liveUrl ?? undefined,
      imageUrl: postCard.imageUrl ?? undefined,
      // Type-safe access: the Prisma PostCard type may not include mediaUrls
      // until the user runs `prisma-generate` after the schema change.
      // The cast lets this compile regardless; at runtime, the field is
      // undefined until the DB column exists (after `prisma-db-push`).
      mediaUrls: (postCard as { mediaUrls?: string[] }).mediaUrls ?? undefined,
    };
    const targetOptions = (target.options ?? {}) as Record<string, unknown>;
    const formatted = formatForPlatform(platform, formatInput, null, targetOptions);

    // 5.1 AI per-platform override (Dialog #1 → generate-ai-content).
    // When the user chose "Generate unique content per platform", each
    // PostTarget carries its own { title, body, tags } in options.aiContent.
    // Apply it AFTER the format engine so the AI copy REPLACES the shared
    // title/summary/description body, while keeping the format engine's
    // url / options / media wiring intact. hashtags come from the AI tags
    // (bare tokens, no '#'); the adapters join them with the platform prefix.
    // A non-empty AI title overrides the shared PostCard title (YouTube /
    // Dev.to headline); an empty title ("" or missing) keeps the shared one —
    // title-less platforms (X, LinkedIn, …) emit "" by prompt design.
    const aiContent = targetOptions.aiContent as
      | { title?: string; body?: string; tags?: string[] }
      | undefined;
    if (aiContent && typeof aiContent.body === 'string' && aiContent.body.trim()) {
      formatted.body = aiContent.body;
      if (
        typeof aiContent.title === 'string' &&
        aiContent.title.trim() &&
        formatted.title !== undefined
      ) {
        formatted.title = aiContent.title.trim();
      }
      if (Array.isArray(aiContent.tags)) {
        formatted.hashtags = aiContent.tags
          .map((t) => String(t).trim().replace(/^#/, ''))
          .filter(Boolean);
      }
    }

    // 6. Call adapter.publish()
    const adapter = this._adapters.get(platform);
    try {
      // 5.5. Proactively refresh expiring credentials BEFORE publish.
      //
      // Adapters that implement refreshCredentials() (Bluesky, YouTube,
      // Instagram) decode their token's expiry + return a refreshed blob when
      // it's near expiry. The worker persists the new blob so the refresh
      // sticks — CRITICAL for Bluesky, which rotates the refresh token on every
      // refreshSession (without persisting, the next job would reuse the
      // now-invalidated old refreshJwt + fail). When the token is still valid
      // the adapter returns the SAME object reference + we skip the re-encrypt
      // + persist round-trip (cheap to call on every job).
      //
      // A refresh AUTH error (refresh token invalid/revoked) is caught by this
      // same try/catch + classified like a publish AUTH failure → REVOKED +
      // FAILED + reconnect hint, no retry. RATE/NETWORK refresh errors rethrow
      // to BullMQ for retry.
      let publishCreds = creds;
      if (adapter.refreshCredentials) {
        const refreshed = await adapter.refreshCredentials(creds);
        if (refreshed !== creds) {
          const newCipher = this._vault.encrypt(refreshed);
          await this._connections.updateCredentials(userId, platform, newCipher);
          publishCreds = refreshed;
          this.logger.log(
            `Refreshed ${platform} credentials for target ${postTargetId} before publish`,
          );
        }
      }

      // Inject the BullMQ retry-attempt number for the X (Twitter) cookie
      // adapter so it can append an invisible dedupe suffix on retry. X's
      // anti-duplicate filter silently rejects tweets that are byte-identical
      // to one posted seconds earlier — without this signal the adapter
      // cannot know it is on a retry, and every retry would send the SAME
      // body, all of which X rejects (the "3/3 fail" production symptom).
      // attemptsMade is 0 on the first run, 1 after the first retry, etc.
      const publishOptions: Record<string, unknown> = { ...(formatted.options || {}) };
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

      // 7. SUCCESS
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
      // postiz inAppNotification on the publish (type 'success', emailed only
      // when the user's sendSuccessEmails pref is on).
      void this._notifications
        ?.inAppNotification(
          userId,
          `Your post has been published on ${platform}`,
          `Your post has been published on ${platform}: ${result.url}`,
          true,
          'success',
        )
        .catch((notifyErr) =>
          this.logger.warn(`Success notification failed for ${postTargetId}: ${notifyErr}`),
        );
      return { success: true };
    } catch (e) {
      // 8. Log EVERY publish failure with full context — postcardId, platform,
      // targetId, attempt number, errorClass, message. The original worker only
      // surfaced RATE/NETWORK failures (via the BullMQ `failed` event) and
      // silently returned for AUTH/VALIDATION/QUOTA — which is why the backend
      // logs showed "no error" for YouTube/Bluesky failures (they were
      // AUTH/VALIDATION class, written only to the PostTarget.error DB column,
      // never to stdout). This single log line is the highest-leverage fix for
      // "I don't see so much error in backend".
      const errorClass = e instanceof PublishError ? e.errorClass : 'UNKNOWN';
      const errMsg = e instanceof Error ? e.message : String(e);
      const attemptsMade = job.attemptsMade ?? 0;
      const maxAttempts = job.opts?.attempts ?? 1;
      this.logger.error(
        `PublishFailed target=${postTargetId} postCard=${postCardId} platform=${platform} ` +
          `attempt=${attemptsMade + 1}/${maxAttempts} ` +
          `errorClass=${errorClass}: ${errMsg}`,
      );
      // Classify the failure through the postflare Outcome pipeline
      // (publish-outcome.ts classifyPublishError) — the explicit
      // retryable-vs-fatal decision, replacing the ad-hoc switch.
      // (The ok:true arm is unreachable for a caught error, but the type
      // demands the narrowing check before the action fields are read.)
      const outcome: PublishOutcome = classifyPublishError(e, {
        attempt: attemptsMade,
        maxAttempts,
      });
      // `=== true` (not truthiness) because the repo typechecks with
      // strictNullChecks:false, where truthiness checks don't narrow.
      if (outcome.ok === true) {
        return { success: true };
      }

      if (outcome.action === 'stale') {
        // postflare `stale`: target changed under the job — abandon without
        // touching it (a reschedule/cancel already wrote its own state).
        this.logger.warn(`Target ${postTargetId} stale — abandoning attempt`);
        return { success: false, skipped: true };
      }

      if (outcome.action === 'retry') {
        // postflare `retry` with a platform-suggested delay: instead of
        // rethrowing into BullMQ's fixed exponential backoff, re-enqueue a
        // delayed job honoring the 429 Retry-After (postflare step.sleep).
        // Only when the platform actually suggested one AND attempts remain —
        // otherwise fall through to BullMQ's own backoff/exhaustion handling.
        if (
          outcome.retryAfterSeconds !== undefined &&
          attemptsMade + 1 < maxAttempts &&
          this._publishQueue
        ) {
          this.logger.warn(
            `Target ${postTargetId} rate-limited — retrying in ${outcome.retryAfterSeconds}s (platform Retry-After)`,
          );
          await this._targets.updateStatus(postTargetId, 'QUEUED', {
            error: `${platform} rate-limited — retrying in ${outcome.retryAfterSeconds}s`,
            errorClass: 'RATE',
          });
          await this._publishQueue.add(
            'publish',
            job.data,
            {
              jobId: `${postTargetId}-retryafter-${attemptsMade + 1}`,
              attempts: maxAttempts - (attemptsMade + 1),
              backoff: { type: 'exponential', delay: 10_000 },
              delay: outcome.retryAfterSeconds * 1000,
            },
          );
          return { success: false, skipped: true };
        }
        // BullMQ auto-retries via `attempts: 3` config; throw to trigger retry
        throw e;
      }

      // outcome.action === 'fail' — terminal. Write the classified status.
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
          void this._notifications
            ?.inAppNotification(
              userId,
              `Reconnect ${platform}`,
              `We couldn't post to ${platform} because its connection was revoked: ${outcome.message}`.slice(0, 500),
              true,
              'info',
            )
            .catch((notifyErr) =>
              this.logger.warn(`Reconnect notification failed for ${postTargetId}: ${notifyErr}`),
            );
          return { success: false }; // permanent — don't retry
        case 'VALIDATION':
          await this._targets.updateStatus(postTargetId, 'FAILED', {
            error: `${platform} rejected: ${outcome.message}`,
            errorClass: 'VALIDATION',
          });
          void this._notifications
            ?.inAppNotification(
              userId,
              `We couldn't post to ${platform}`,
              `We couldn't post to ${platform} — the platform rejected the content: ${outcome.message}`.slice(0, 500),
              true,
              'fail',
            )
            .catch((notifyErr) =>
              this.logger.warn(`Failure notification failed for ${postTargetId}: ${notifyErr}`),
            );
          return { success: false }; // permanent
        case 'QUOTA':
          await this._targets.updateStatus(postTargetId, 'SKIPPED', {
            error: `${platform} quota exhausted: ${outcome.message}`,
            errorClass: 'QUOTA',
          });
          return { success: false, skipped: true }; // skipped (not retried)
        default: {
          // Exhausted retries or unknown terminal error.
          await this._targets.updateStatus(postTargetId, 'FAILED', {
            error: `${platform} publish failed: ${outcome.message}`,
            errorClass: outcome.errorClass,
          });
          void this._notifications
            ?.inAppNotification(
              userId,
              `We couldn't post to ${platform}`,
              `We couldn't post to ${platform}: ${outcome.message}`.slice(0, 500),
              true,
              'fail',
            )
            .catch((notifyErr) =>
              this.logger.warn(`Failure notification failed for ${postTargetId}: ${notifyErr}`),
            );
          return { success: false };
        }
      }
    }
  }
}
