// /home/z/my-project/netamplify-app/apps/backend/src/services/tags/tags.service.ts
// NetAmplify — TagsService (M6 tags panel, additive).
//
// Tag CRUD + attach/detach on PostCards, all userId-scoped:
//   GET    /api/tags                          → TagView[]
//   POST   /api/tags { name, color }          → TagView
//   PATCH  /api/tags/:id { name?, color? }    → TagView
//   DELETE /api/tags/:id                      → 204 (PostCardTag rows cascade)
//   POST   /api/postcards/:id/tags { tagId }  → { ok: true }
//   DELETE /api/postcards/:id/tags/:tagId     → 204
//
// Per docs/07-SECURITY-ACCESS.md §3: ownership comes from the session
// (req.user.id) — the :id params only locate rows, never authorize.

import { Injectable, Inject } from '@nestjs/common';
import {
  TagRepository,
  PostCardTagRepository,
  type TagWithCards,
} from '@netamplify/nestjs-libraries/database/prisma/tags/tags.repository';
import { PostCardRepository } from '@netamplify/nestjs-libraries/database/prisma/postcards/postcards.repository';
import { ServiceError } from '@netamplify/nestjs-libraries/services/error.mapper';
import {
  TAG_CREATE_SCHEMA,
  TAG_UPDATE_SCHEMA,
  POSTCARD_TAG_ATTACH_SCHEMA,
  type TagCreateInput,
  type TagUpdateInput,
  type PostCardTagAttachInput,
} from '@netamplify/nestjs-libraries/validation/schemas';

/**
 * Safe Tag view (returned to API consumers). Matches the web client's
 * `Tag` type — postCardIds lets the tags panel show attached PostCards.
 */
export interface TagView {
  id: string;
  name: string;
  color: string;
  createdAt: string;
  postCardIds: string[];
}

function toView(tag: TagWithCards): TagView {
  return {
    id: tag.id,
    name: tag.name,
    color: tag.color,
    createdAt: tag.createdAt.toISOString(),
    postCardIds: tag.postCardTags.map((t) => t.postCardId),
  };
}

@Injectable()
export class TagsService {
  constructor(
    @Inject(TagRepository) private readonly _tags: TagRepository,
    @Inject(PostCardTagRepository) private readonly _postCardTags: PostCardTagRepository,
    @Inject(PostCardRepository) private readonly _postcards: PostCardRepository,
  ) {}

  /** GET /api/tags — the requesting user's tags, newest first. */
  async list(userId: string): Promise<TagView[]> {
    const tags = await this._tags.listByUser(userId);
    return tags.map(toView);
  }

  /** POST /api/tags { name, color } — name unique per user (409 on dupe). */
  async create(userId: string, rawInput: unknown): Promise<TagView> {
    const parsed = TAG_CREATE_SCHEMA.safeParse(rawInput);
    if (!parsed.success) {
      throw new ServiceError('VALIDATION_ERROR', 'Invalid tag input', undefined, parsed.error);
    }
    const input = parsed.data as TagCreateInput;

    // TAG_NAME_SCHEMA trims AFTER min-length — re-check for whitespace-only.
    if (!input.name) {
      throw new ServiceError('VALIDATION_ERROR', 'Invalid tag input', {
        name: 'Name is required',
      });
    }

    const existing = await this._tags.findByName(userId, input.name);
    if (existing) {
      throw new ServiceError(
        'CONFLICT',
        `Tag "${input.name}" already exists — tag names must be unique`,
      );
    }

    const tag = await this._tags.create(userId, {
      name: input.name,
      color: input.color,
    });
    return toView(tag);
  }

  /** PATCH /api/tags/:id { name?, color? } — partial update, 404 if not owner. */
  async update(userId: string, id: string, rawInput: unknown): Promise<TagView> {
    const parsed = TAG_UPDATE_SCHEMA.safeParse(rawInput);
    if (!parsed.success) {
      throw new ServiceError('VALIDATION_ERROR', 'Invalid tag update input', undefined, parsed.error);
    }
    const input = parsed.data as TagUpdateInput;

    if (!input.name && !input.color) {
      throw new ServiceError('VALIDATION_ERROR', 'Nothing to update — provide name and/or color');
    }

    // Whitespace-only name (see create) → treat as missing.
    if (input.name !== undefined && !input.name) {
      throw new ServiceError('VALIDATION_ERROR', 'Invalid tag update input', {
        name: 'Name is required',
      });
    }

    const tag = await this._tags.findById(userId, id);
    if (!tag) {
      throw new ServiceError('NOT_FOUND', `Tag ${id} not found`);
    }

    // Renaming into another tag's name → conflict (unless it's our own name).
    if (input.name && input.name !== tag.name) {
      const clash = await this._tags.findByName(userId, input.name);
      if (clash && clash.id !== id) {
        throw new ServiceError(
          'CONFLICT',
          `Tag "${input.name}" already exists — tag names must be unique`,
        );
      }
    }

    const updated = await this._tags.update(userId, id, {
      ...(input.name ? { name: input.name } : {}),
      ...(input.color ? { color: input.color } : {}),
    });
    if (!updated) {
      throw new ServiceError('NOT_FOUND', `Tag ${id} not found`);
    }
    return toView(updated);
  }

  /** DELETE /api/tags/:id → 204. PostCardTag rows cascade per schema. */
  async delete(userId: string, id: string): Promise<void> {
    const deleted = await this._tags.deleteById(userId, id);
    if (!deleted) {
      throw new ServiceError('NOT_FOUND', `Tag ${id} not found`);
    }
  }

  /**
   * POST /api/postcards/:id/tags { tagId } → 201 { ok: true }.
   * Idempotent: attaching an already-attached tag returns { ok: true }.
   * 404 when the PostCard or the Tag is not the requesting user's.
   */
  async attach(userId: string, postCardId: string, rawInput: unknown): Promise<{ ok: true }> {
    const parsed = POSTCARD_TAG_ATTACH_SCHEMA.safeParse(rawInput);
    if (!parsed.success) {
      throw new ServiceError('VALIDATION_ERROR', 'Invalid attach input', undefined, parsed.error);
    }
    const input = parsed.data as PostCardTagAttachInput;

    // Ownership: the PostCard must be the requesting user's.
    const postCard = await this._postcards.findById(userId, postCardId);
    if (!postCard) {
      throw new ServiceError('NOT_FOUND', `PostCard ${postCardId} not found`);
    }

    // Ownership: the Tag must be the requesting user's.
    const tag = await this._tags.findById(userId, input.tagId);
    if (!tag) {
      throw new ServiceError('NOT_FOUND', `Tag ${input.tagId} not found`);
    }

    // Idempotency: already attached → no-op success.
    const existing = await this._postCardTags.findExisting(postCardId, input.tagId);
    if (existing) {
      return { ok: true };
    }

    await this._postCardTags.create(postCardId, input.tagId);
    return { ok: true };
  }

  /**
   * DELETE /api/postcards/:id/tags/:tagId → 204.
   * 404 when the PostCard/Tag isn't owned, or the tag isn't attached.
   */
  async detach(userId: string, postCardId: string, tagId: string): Promise<void> {
    const postCard = await this._postcards.findById(userId, postCardId);
    if (!postCard) {
      throw new ServiceError('NOT_FOUND', `PostCard ${postCardId} not found`);
    }

    const tag = await this._tags.findById(userId, tagId);
    if (!tag) {
      throw new ServiceError('NOT_FOUND', `Tag ${tagId} not found`);
    }

    const detached = await this._postCardTags.deleteById(postCardId, tagId);
    if (!detached) {
      throw new ServiceError(
        'NOT_FOUND',
        `Tag ${tagId} is not attached to PostCard ${postCardId}`,
      );
    }
  }
}
