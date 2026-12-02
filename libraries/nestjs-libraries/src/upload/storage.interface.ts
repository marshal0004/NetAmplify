// NetAmplify — storage provider interface.
//
// Abstraction over where uploaded media files live so the upload + media
// controllers don't hard-code local disk. Two implementations:
//   - LocalStorageProvider  → writes to UPLOADS_DIR, returns relative /uploads/<file>
//   - S3StorageProvider      → uploads to an S3-compatible bucket (Backblaze B2,
//                              Cloudflare R2, Supabase, AWS S3) and returns a
//                              public HTTPS URL.
//
// The provider is selected at boot by STORAGE_PROVIDER env (storage.module.ts).
// This is the layer the reference repos (Postiz upload.factory.ts, Postflare
// R2 binding) have and NetAmplify was missing — it replaces the catbox.moe
// fallback that broke Instagram publishing (Meta's servers cannot reliably
// fetch from a rate-limited anonymous file host).

import type { Readable } from 'stream';

/** Result of storing one uploaded file. */
export interface StoredFile {
  /** Public URL the browser + platform APIs use to fetch the media.
   *  - local: relative "/uploads/<filename>" (browser resolves against origin)
   *  - s3:    absolute "https://<public-url>/<key>" */
  url: string;
  /** Storage key / local filename. Used by MediaController for list + delete. */
  filename: string;
  size: number;
  mimeType: string;
}

/** One row in the media library listing. */
export interface MediaListItem {
  filename: string;
  url: string;
  mimeType: string;
  size: number;
  isVideo: boolean;
  uploadedAt: string;
}

/**
 * Storage provider contract. Implementations must be stateless beyond the
 * constructor (NestJS singleton scope).
 *
 * All methods are user-scoped: the caller passes the authenticated userId and
 * the provider enforces that list/delete only touch files prefixed with
 * `${userId}-` (the same owner-scoping the upload controller uses for
 * filenames).
 */
export interface IStorageProvider {
  /**
   * Persist an uploaded file. The multer file is already on disk at `file.path`
   * (diskStorage) — the provider reads it from there.
   *
   * For s3: reads the bytes, PutObject to the bucket, deletes the local temp
   * file, returns the public bucket URL.
   * For local: the file is already saved by multer; returns the relative URL.
   */
  uploadFile(file: Express.Multer.File, userId: string): Promise<StoredFile>;

  /** List the user's media (newest first). Returns [] if none. */
  listUserMedia(userId: string): Promise<MediaListItem[]>;

  /** Delete one of the user's files. Throws if not found or not owned. */
  deleteUserFile(userId: string, filename: string): Promise<void>;

  /** true for cloud providers (s3), false for local disk. */
  isCloud(): boolean;

  /**
   * Persist a raw in-memory buffer (NOT a multer file) and return its public
   * URL + storage key. Used by platform adapters that transform media before
   * publishing — e.g. the Instagram adapter letterbox-pads an out-of-ratio
   * image with sharp, then re-uploads the padded JPEG so Meta's servers can
   * fetch a valid-aspect-ratio URL.
   *
   * Not user-scoped (unlike uploadFile): the buffer is a transient derivative
   * of an already-user-owned file, so the generated key is not userId-prefixed
   * and the result is not returned by listUserMedia.
   */
  uploadBuffer(data: Buffer, mimeType: string, ext: string): Promise<StoredFile>;
}

/** NestJS DI token for the storage provider. */
export const STORAGE_PROVIDER = Symbol('STORAGE_PROVIDER');
