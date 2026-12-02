// NetAmplify — S3StorageProvider.
//
// Implements IStorageProvider for any S3-compatible bucket:
//   - Backblaze B2     (S3_ENDPOINT=https://s3.<region>.backblazeb2.com)
//   - Cloudflare R2    (S3_ENDPOINT=https://<account>.r2.cloudflarestorage.com)
//   - Supabase Storage (S3_ENDPOINT=https://<project>.supabase.co/storage/v1/s3)
//   - AWS S3            (S3_ENDPOINT=https://s3.<region>.amazonaws.com)
//
// Why this replaces catbox.moe:
//   Instagram / Threads / Facebook Content Publishing APIs are URL-only —
//   Meta's servers fetch the media from the URL you give them. catbox.moe is a
//   free anonymous file host that rate-limits aggressively and sometimes
//   blocks Meta's crawlers, causing the exact failures seen in the logs:
//     - "catbox.moe returned an unexpected response: " (empty body on rate limit)
//     - "Instagram /media create failed (500): OAuthException code 1" (Meta can't fetch)
//   A real S3-compatible bucket (B2 free tier: 10 GB + 1 GB/day egress, phone
//   verification only) gives a stable public HTTPS URL Meta can always fetch.
//
// Configuration (.env):
//   STORAGE_PROVIDER=s3
//   S3_ENDPOINT=https://s3.us-west-004.backblazeb2.com
//   S3_REGION=us-west-004        (B2: the region from your bucket; R2: "auto")
//   S3_ACCESS_KEY_ID=keyID
//   S3_SECRET_ACCESS_KEY=applicationKey
//   S3_BUCKET=netamplify-media
//   S3_PUBLIC_URL=https://f000.backblazeb2.com/file/netamplify-media
//     ↑ the URL where public files are served (no trailing slash). For B2 this
//       is the bucket's "Friendly URL"; for R2 it's the r2.dev or custom domain.
//
// The bucket must be configured PUBLIC (B2: "Files in Bucket are: Public";
// R2: connect a custom domain or enable r2.dev). We do NOT set per-object ACL
// because B2/R2 don't support ACL the way AWS S3 does — bucket-level public is
// the supported path.

import { Injectable, Logger } from '@nestjs/common';
import {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand,
  ListObjectsV2Command,
} from '@aws-sdk/client-s3';
import { readFileSync, unlinkSync } from 'fs';
import { extname } from 'path';
import { makeId } from '@netamplify/nestjs-libraries/services/make.is';
import {
  IStorageProvider,
  StoredFile,
  MediaListItem,
} from './storage.interface';
import { isVideoMedia } from '../services/uploads-dir';

const EXT_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
};

@Injectable()
export class S3StorageProvider implements IStorageProvider {
  private readonly logger = new Logger(S3StorageProvider.name);
  private readonly client: S3Client;
  private readonly bucket: string;
  private readonly publicUrl: string;

  constructor() {
    const endpoint = process.env.S3_ENDPOINT;
    const region = process.env.S3_REGION || 'us-east-1';
    const accessKeyId = process.env.S3_ACCESS_KEY_ID;
    const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY;
    const bucket = process.env.S3_BUCKET;
    const publicUrl = (process.env.S3_PUBLIC_URL || '').replace(/\/+$/, '');

    const missing = [
      ['S3_ENDPOINT', endpoint],
      ['S3_ACCESS_KEY_ID', accessKeyId],
      ['S3_SECRET_ACCESS_KEY', secretAccessKey],
      ['S3_BUCKET', bucket],
      ['S3_PUBLIC_URL', publicUrl],
    ].filter(([, v]) => !v);
    if (missing.length) {
      throw new Error(
        `S3StorageProvider: missing env vars: ${missing
          .map(([k]) => k)
          .join(', ')}. Set STORAGE_PROVIDER=local or configure all S3_* vars.`,
      );
    }

    this.client = new S3Client({
      endpoint: endpoint!,
      region,
      credentials: {
        accessKeyId: accessKeyId!,
        secretAccessKey: secretAccessKey!,
      },
      // B2/R2 don't need the CRC32 checksums AWS SDK v3 adds by default —
      // sending them makes B2 reject some puts with a signature mismatch.
      // Disabling request checksums matches what Postiz's CloudflareStorage
      // does (it strips the x-amz-checksum-* headers via middleware).
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
    this.bucket = bucket!;
    this.publicUrl = publicUrl!;
  }

  isCloud(): boolean {
    return true;
  }

  async uploadFile(
    file: Express.Multer.File,
    userId: string,
  ): Promise<StoredFile> {
    if (!file.path) {
      throw new Error(
        'S3StorageProvider: multer file has no path — diskStorage must be used',
      );
    }

    // Read the bytes multer saved to disk, then delete the local temp file so
    // UPLOADS_DIR doesn't accumulate duplicates of every upload.
    const body = readFileSync(file.path);
    try {
      unlinkSync(file.path);
    } catch {
      // best-effort — the S3 upload is the real signal
    }

    const ext = extname(file.originalname).toLowerCase() || `.${file.mimetype.split('/')[1] || 'bin'}`;
    const key = `${userId}-${makeId(10)}${ext}`;

    try {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: key,
          Body: body,
          ContentType: file.mimetype,
        }),
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.error(`S3 PutObject failed for key ${key}: ${msg}`);
      throw new Error(`Failed to upload media to S3 storage: ${msg}`);
    }

    return {
      url: `${this.publicUrl}/${key}`,
      filename: key,
      size: file.size,
      mimeType: file.mimetype,
    };
  }

  /**
   * Persist a raw buffer (e.g. a sharp-padded IG image) to the bucket and
   * return the public HTTPS URL Meta's servers fetch. Not user-scoped — the
   * key is `igpad-<id><ext>` (not userId-prefixed) so it does not appear in
   * listUserMedia.
   */
  async uploadBuffer(data: Buffer, mimeType: string, ext: string): Promise<StoredFile> {
    const key = `igpad-${makeId(12)}${ext}`;
    try {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: key,
          Body: data,
          ContentType: mimeType,
        }),
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.error(`S3 PutObject(buffer) failed for key ${key}: ${msg}`);
      throw new Error(`Failed to upload media buffer to S3 storage: ${msg}`);
    }
    return {
      url: `${this.publicUrl}/${key}`,
      filename: key,
      size: data.length,
      mimeType,
    };
  }

  async listUserMedia(userId: string): Promise<MediaListItem[]> {
    const items: MediaListItem[] = [];
    let continuationToken: string | undefined;
    do {
      const resp = await this.client.send(
        new ListObjectsV2Command({
          Bucket: this.bucket,
          Prefix: `${userId}-`,
          ContinuationToken: continuationToken,
          MaxKeys: 1000,
        }),
      );
      for (const obj of resp.Contents || []) {
        const filename = obj.Key!;
        const ext = extname(filename).toLowerCase();
        const mime = EXT_MIME[ext];
        if (!mime) continue;
        items.push({
          filename,
          url: `${this.publicUrl}/${filename}`,
          mimeType: mime,
          size: obj.Size || 0,
          isVideo: isVideoMedia(filename),
          uploadedAt: (obj.LastModified || new Date()).toISOString(),
        });
      }
      continuationToken = resp.IsTruncated
        ? resp.NextContinuationToken
        : undefined;
    } while (continuationToken);

    items.sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
    return items;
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
    await this.client.send(
      new DeleteObjectCommand({ Bucket: this.bucket, Key: filename }),
    );
  }
}
