// /home/z/my-project/netamplify-app/libraries/nestjs-libraries/src/database/prisma/tags/tags.repository.ts
// NetAmplify — Tag + PostCardTag repositories (M6 tags panel, additive).
//
// Per docs/07-SECURITY-ACCESS.md §3 R1: "Every Prisma read/write of user-owned
// models includes userId from the SESSION (never from request body/params)."
// Tag queries are always scoped by userId; PostCardTag join rows are only
// written after the owning service has verified BOTH the PostCard and the
// Tag belong to the requesting user.

import { Injectable, Inject } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import type { Tag, PostCardTag } from '@prisma/client';

/** Tag row + the PostCards it is attached to (postCardIds for the view). */
export type TagWithCards = Tag & { postCardTags: Array<{ postCardId: string }> };

@Injectable()
export class TagRepository {
  constructor(@Inject(PrismaService) private readonly _prisma: PrismaService) {}

  async listByUser(userId: string): Promise<TagWithCards[]> {
    return this._prisma.tag.findMany({
      where: { userId },
      include: { postCardTags: { select: { postCardId: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findById(userId: string, id: string): Promise<TagWithCards | null> {
    return this._prisma.tag.findFirst({
      where: { id, userId }, // userId scoping prevents cross-user access
      include: { postCardTags: { select: { postCardId: true } } },
    });
  }

  /** Name-uniqueness pre-check (@@unique([userId, name]) backstop). */
  async findByName(userId: string, name: string): Promise<Tag | null> {
    return this._prisma.tag.findFirst({
      where: { userId, name },
    });
  }

  async create(userId: string, data: { name: string; color: string }): Promise<TagWithCards> {
    return this._prisma.tag.create({
      data: { userId, name: data.name, color: data.color },
      include: { postCardTags: { select: { postCardId: true } } },
    });
  }

  async update(
    userId: string,
    id: string,
    data: Partial<{ name: string; color: string }>,
  ): Promise<TagWithCards | null> {
    const existing = await this.findById(userId, id);
    if (!existing) return null;
    return this._prisma.tag.update({
      where: { id },
      data,
      include: { postCardTags: { select: { postCardId: true } } },
    });
  }

  async deleteById(userId: string, id: string): Promise<boolean> {
    const existing = await this.findById(userId, id);
    if (!existing) return false;
    // PostCardTag rows cascade per schema (onDelete: Cascade on Tag side)
    await this._prisma.tag.delete({ where: { id } });
    return true;
  }
}

@Injectable()
export class PostCardTagRepository {
  constructor(@Inject(PrismaService) private readonly _prisma: PrismaService) {}

  /** Composite-PK lookup — does this (postCard, tag) pair exist? */
  async findExisting(postCardId: string, tagId: string): Promise<PostCardTag | null> {
    return this._prisma.postCardTag.findUnique({
      where: { postCardId_tagId: { postCardId, tagId } },
    });
  }

  /**
   * Attach a Tag to a PostCard. The caller (TagsService) has already
   * verified ownership of BOTH rows — this only writes the join row.
   */
  async create(postCardId: string, tagId: string): Promise<PostCardTag> {
    return this._prisma.postCardTag.create({
      data: { postCardId, tagId },
    });
  }

  /**
   * Detach a Tag from a PostCard. Returns false when the pair doesn't
   * exist (caller maps that to 404 "tag not attached").
   */
  async deleteById(postCardId: string, tagId: string): Promise<boolean> {
    const existing = await this.findExisting(postCardId, tagId);
    if (!existing) return false;
    await this._prisma.postCardTag.delete({
      where: { postCardId_tagId: { postCardId, tagId } },
    });
    return true;
  }
}
