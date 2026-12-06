// /home/z/my-project/netamplify-app/libraries/nestjs-libraries/src/database/prisma/posts/posts.repository.ts
// NetAmplify — Post + PostTarget repositories (for publish flow).
//
// Per docs/02-SRS.md FR-012: "Creates Post + one PostTarget per platform,
// enqueues one BullMQ job per target."

import { Injectable, Inject } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import type { Post, PostTarget, Prisma, Platform } from '@prisma/client';

/** The additive PostCard projection posts expose (M3 calendar title binding;
 * M4 drawer adds description + techStack for the post details panel). */
export interface PostCardView {
  id: string;
  title: string;
  summary: string;
  description: string;
  techStack: string[];
}

@Injectable()
export class PostRepository {
  constructor(@Inject(PrismaService) private readonly _prisma: PrismaService) {}

  /**
   * Create a Post + all PostTargets in a single transaction (atomic).
   * If any target fails validation, the whole publish is rolled back.
   *
   * Per FR-012: requestId is unique — duplicate publishes return the same Post.
   */
  async createWithTargets(
    userId: string,
    postCardId: string,
    requestId: string | undefined,
    targets: Array<{ platform: Platform; connectionId: string | null; options?: Record<string, unknown> }>,
    scheduledAt?: Date,
  ): Promise<{ post: Post; targets: PostTarget[] }> {
    return this._prisma.$transaction(async (tx) => {
      const post = await tx.post.create({
        data: {
          userId,
          postCardId,
          ...(requestId ? { requestId } : {}),
          // Persist the scheduled time on the Post row itself, not just on
          // the delayed BullMQ job — the M3 calendar places posts by
          // Post.scheduledAt, so a scheduled publish without this column
          // would leave the post without a calendar slot. (Bug found during
          // live endpoint verification: scheduled publishes stored NULL.)
          ...(scheduledAt ? { scheduledAt } : {}),
          targets: {
            create: targets.map((t) => ({
              platform: t.platform,
              connectionId: t.connectionId,
              status: 'QUEUED',
              options: (t.options ?? null) as Prisma.InputJsonValue,
            })),
          },
        },
        include: { targets: true },
      });
      return { post, targets: post.targets };
    });
  }

  /**
   * Idempotency: lookup by requestId scoped to the user (the unique
   * constraint is @@unique([userId, requestId]) — a global one would 500 on
   * cross-user key collisions). If found, return existing Post.
   * Per FR-012: "double-click publish creates ONE post (idempotency via
   * client request id)."
   */
  async findByRequestId(userId: string, requestId: string): Promise<Post | null> {
    return this._prisma.post.findFirst({
      where: { requestId, userId },
    });
  }

  async findById(userId: string, id: string): Promise<(Post & { targets: PostTarget[]; postCard?: PostCardView }) | null> {
    return this._prisma.post.findFirst({
      where: { id, userId },
      // postCard select is additive (M3 calendar: id/title/summary; M4 drawer
      // adds description/techStack for the History post details panel).
      include: { targets: true, postCard: { select: { id: true, title: true, summary: true, description: true, techStack: true } } },
    });
  }

  async listByUser(
    userId: string,
    page: number = 1,
    pageSize: number = 20,
    filters: { platform?: Platform; status?: string } = {},
  ): Promise<{ items: Array<Post & { targets: PostTarget[]; postCard?: PostCardView }>; total: number; page: number; pageSize: number }> {
    const skip = (page - 1) * pageSize;
    const where: Prisma.PostWhereInput = { userId };
    if (filters.platform) {
      where.targets = { some: { platform: filters.platform } };
    }
    if (filters.status) {
      where.targets = { some: { status: filters.status as never } };
    }
    const [items, total] = await Promise.all([
      this._prisma.post.findMany({
        where,
        // postCard select is additive (M3 calendar: id/title/summary; M4
        // drawer adds description/techStack) — see findById.
        include: { targets: true, postCard: { select: { id: true, title: true, summary: true, description: true, techStack: true } } },
        orderBy: { createdAt: 'desc' },
        skip,
        take: pageSize,
      }),
      this._prisma.post.count({ where }),
    ]);
    return { items, total, page, pageSize };
  }

  /**
   * Update a Post's scheduledAt (additive M3 reschedule endpoint:
   * PATCH /api/posts/:id). Ownership-scoped — returns null if the post
   * doesn't belong to the user.
   */
  async updateScheduledAt(
    userId: string,
    id: string,
    scheduledAt: Date,
  ): Promise<Post | null> {
    const existing = await this.findById(userId, id);
    if (!existing) return null;
    return this._prisma.post.update({
      where: { id },
      data: { scheduledAt },
    });
  }

  /**
   * Delete a Post + its PostTargets (cascade per schema) for the owning
   * user (additive M3 cancel endpoint: DELETE /api/posts/:id).
   *
   * BullMQ jobs for the deleted targets are intentionally left in the
   * queue — the worker's target lookup misses and the job completes as a
   * no-op (queue.worker.ts logs "Target not found — skipping job").
   */
  async deleteById(userId: string, id: string): Promise<boolean> {
    const existing = await this.findById(userId, id);
    if (!existing) return false;
    await this._prisma.post.delete({ where: { id } }); // PostTargets cascade
    return true;
  }
}

@Injectable()
export class PostTargetRepository {
  constructor(@Inject(PrismaService) private readonly _prisma: PrismaService) {}

  async findById(postId: string, targetId: string): Promise<PostTarget | null> {
    return this._prisma.postTarget.findFirst({
      where: { id: targetId, postId },
    });
  }

  /**
   * Update target status + optional error message.
   * Per docs/03-ARCHITECTURE.md "Failure Classification":
   *   AUTH → FAILED + "Reconnect this platform"
   *   RATE → backoff retry, then FAILED
   *   VALIDATION → FAILED, surface platform message
   *   NETWORK → backoff retry
   *   QUOTA → SKIPPED with explanation
   */
  async updateStatus(
    targetId: string,
    status: 'QUEUED' | 'PUBLISHING' | 'SUCCESS' | 'FAILED' | 'SKIPPED',
    data: {
      platformPostUrl?: string;
      platformPostId?: string;
      error?: string;
      errorClass?: string;
      attempts?: number;
      publishedAt?: Date;
    } = {},
  ): Promise<PostTarget> {
    return this._prisma.postTarget.update({
      where: { id: targetId },
      data: {
        status,
        platformPostUrl: data.platformPostUrl,
        platformPostId: data.platformPostId,
        error: data.error,
        errorClass: data.errorClass,
        attempts: data.attempts,
        publishedAt: data.publishedAt,
      },
    });
  }

  /**
   * Mark target as PUBLISHING (worker picked it up) + increment attempts.
   */
  async markPublishing(targetId: string): Promise<PostTarget> {
    return this._prisma.postTarget.update({
      where: { id: targetId },
      data: { status: 'PUBLISHING', attempts: { increment: 1 } },
    });
  }

  /**
   * Mark target as SUCCESS with the platform permalink.
   */
  async markSuccess(targetId: string, url: string, platformPostId: string): Promise<PostTarget> {
    return this._prisma.postTarget.update({
      where: { id: targetId },
      data: {
        status: 'SUCCESS',
        platformPostUrl: url,
        platformPostId,
        publishedAt: new Date(),
      },
    });
  }
}
