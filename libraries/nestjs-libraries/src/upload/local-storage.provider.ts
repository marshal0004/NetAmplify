// NetAmplify — LocalStorageProvider.
//
// Implements IStorageProvider for the STORAGE_PROVIDER=local (default) case.
// The upload controller's multer diskStorage already saves the file to
// UPLOADS_DIR with the `{userId}-{hex}{ext}` filename — this provider just
// reports that location + lists/deletes from the same directory.
//
// This is exactly the behavior NetAmplify had before the storage abstraction;
// it exists so the upload + media controllers can be storage-agnostic.

import { readdirSync, statSync, unlinkSync, existsSync, writeFileSync } from 'fs';
import { join, extname } from 'path';
import { randomBytes } from 'crypto';
import { Injectable } from '@nestjs/common';
import {
  IStorageProvider,
  StoredFile,
  MediaListItem,
} from './storage.interface';
import {
  UPLOADS_DIR,
  isVideoMedia,
} from '../services/uploads-dir';

const EXT_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
};

@Injectable()
export class LocalStorageProvider implements IStorageProvider {
  isCloud(): boolean {
    return false;
  }

  /**
   * The multer diskStorage has already saved `file` to UPLOADS_DIR with the
   * `{userId}-{hex}{ext}` filename. Just report it.
   */
  async uploadFile(file: Express.Multer.File, _userId: string): Promise<StoredFile> {
    return {
      url: `/uploads/${file.filename}`,
      filename: file.filename,
      size: file.size,
      mimeType: file.mimetype,
    };
  }

  /**
   * Persist a raw buffer (e.g. a sharp-padded IG image) to UPLOADS_DIR and
   * return the relative `/uploads/<file>` URL. The IG adapter's
   * ensurePublicMediaUrl() resolves this against PUBLIC_APP_URL so Meta's
   * servers fetch an absolute HTTPS URL. Not user-scoped — the key is
   * `igpad-<hex><ext>` so it does not appear in any user's listUserMedia.
   */
  async uploadBuffer(data: Buffer, mimeType: string, ext: string): Promise<StoredFile> {
    const filename = `igpad-${randomBytes(12).toString('hex')}${ext}`;
    writeFileSync(join(UPLOADS_DIR, filename), data);
    return {
      url: `/uploads/${filename}`,
      filename,
      size: data.length,
      mimeType,
    };
  }

  async listUserMedia(userId: string): Promise<MediaListItem[]> {
    try {
      const entries = readdirSync(UPLOADS_DIR);
      const items: MediaListItem[] = [];
      for (const filename of entries) {
        if (!filename.startsWith(`${userId}-`)) continue;
        const ext = extname(filename).toLowerCase();
        const mime = EXT_MIME[ext];
        if (!mime) continue;
        const filePath = join(UPLOADS_DIR, filename);
        const stat = statSync(filePath);
        items.push({
          filename,
          url: `/uploads/${filename}`,
          mimeType: mime,
          size: stat.size,
          isVideo: isVideoMedia(filename),
          uploadedAt: stat.mtime.toISOString(),
        });
      }
      items.sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
      return items;
    } catch {
      return [];
    }
  }

  async deleteUserFile(userId: string, filename: string): Promise<void> {
    if (
      !filename ||
      filename.includes('/') ||
      filename.includes('\\') ||
      filename.includes('..')
    ) {
      throw new Error('Invalid filename');
    }
    if (!filename.startsWith(`${userId}-`)) {
      throw new Error('Not found');
    }
    const filePath = join(UPLOADS_DIR, filename);
    if (!existsSync(filePath)) {
      throw new Error('Not found');
    }
    unlinkSync(filePath);
  }
}
