// /home/z/my-project/netamplify-ref/apps/backend/src/services/upload/media.controller.ts
// NetAmplify — MediaController.
//
// GET    /api/media           — lists the current user's uploaded media
//                               (images + videos), newest first. Powers the
//                               PostCard composer's Media Library grid.
// DELETE /api/media/:filename — removes a media file (owner-scoped: the
//                               filename must start with `${userId}-`).
//
// Both endpoints delegate to the IStorageProvider — so the same controller
// works for STORAGE_PROVIDER=local (reads UPLOADS_DIR) and STORAGE_PROVIDER=s3
// (lists/deletes objects in the B2/R2/Supabase bucket).

import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Req,
  UseGuards,
  Inject,
} from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import {
  STORAGE_PROVIDER,
  type IStorageProvider,
  type MediaListItem,
} from '@netamplify/nestjs-libraries/upload/storage.interface';
import {
  errorMapper,
  ServiceError,
} from '@netamplify/nestjs-libraries/services/error.mapper';

export type MediaItem = MediaListItem;

function getUserId(req: Request): string {
  const user = req.user as { id?: string } | undefined;
  if (!user?.id) {
    throw new ServiceError('UNAUTHENTICATED', 'Authentication required');
  }
  return user.id;
}

@Controller('api/media')
@UseGuards(JwtAuthGuard)
export class MediaController {
  constructor(
    @Inject(STORAGE_PROVIDER) private readonly storage: IStorageProvider,
  ) {}

  /**
   * GET /api/media → MediaItem[]
   *
   * Lists the current user's uploaded media (newest first). Returns [] if
   * none — never throws. The storage provider handles local disk vs S3 bucket.
   */
  @Get()
  @HttpCode(200)
  async list(@Req() req: Request): Promise<MediaItem[]> {
    const userId = getUserId(req);
    try {
      return await this.storage.listUserMedia(userId);
    } catch {
      // Storage unavailable / misconfigured → empty library (no uploads yet).
      return [];
    }
  }

  /**
   * DELETE /api/media/:filename → 204
   *
   * Removes a media file from the user's library. The filename MUST start with
   * `${userId}-` (path-traversal + cross-user guard). Returns 404 if the file
   * doesn't exist.
   */
  @Delete(':filename')
  @HttpCode(204)
  async delete(
    @Param('filename') filename: string,
    @Req() req: Request,
  ): Promise<void> {
    const userId = getUserId(req);
    try {
      // Path-traversal guard — filename must be a bare name.
      if (
        !filename ||
        filename.includes('/') ||
        filename.includes('\\') ||
        filename.includes('..')
      ) {
        throw new ServiceError('VALIDATION_ERROR', 'Invalid filename');
      }
      // Owner-scoped — the file must belong to this user. The storage provider
      // enforces this too, but check first so we return NOT_FOUND (not a
      // permission error) without leaking whether the file exists.
      if (!filename.startsWith(`${userId}-`)) {
        throw new ServiceError('NOT_FOUND', 'Media not found');
      }
      await this.storage.deleteUserFile(userId, filename);
    } catch (e) {
      // Map "Not found" from the provider to a 404; rethrow everything else.
      const msg = e instanceof Error ? e.message : String(e);
      if (msg.includes('Not found') || msg.includes('NotFound')) {
        throw new ServiceError('NOT_FOUND', 'Media not found');
      }
      throw errorMapper(e);
    }
  }
}
