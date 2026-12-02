// Runtime regression test for IStorageProvider.uploadBuffer.
//
// uploadBuffer was added to close the gap that broke Instagram publishing on
// main: the IG adapter's normalizeInstagramImage letterbox-pads an out-of-ratio
// image with sharp, then re-uploads the padded JPEG via storage.uploadBuffer so
// Meta's servers can fetch a valid-aspect-ratio URL. The method was called
// (instagram.adapter.ts) but missing from the interface + both providers, so
// any IG publish of an out-of-ratio image failed. This test pins the contract.

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { mkdirSync, rmSync, readFileSync, existsSync } from 'fs';
import { join } from 'path';

describe('IStorageProvider.uploadBuffer (IG normalize fix)', () => {
  let tmpDir: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let LocalStorageProvider: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let S3StorageProvider: any;

  beforeAll(async () => {
    tmpDir = join(process.cwd(), '.tmp-uploadbuf-test');
    rmSync(tmpDir, { recursive: true, force: true });
    mkdirSync(tmpDir, { recursive: true });
    // UPLOADS_DIR is computed at uploads-dir module load from UPLOAD_DIRECTORY.
    // Set it BEFORE the (re)import so LocalStorageProvider writes into tmpDir.
    process.env.UPLOAD_DIRECTORY = tmpDir;
    vi.resetModules();
    const local = await import('./local-storage.provider');
    const s3 = await import('./s3-storage.provider');
    LocalStorageProvider = local.LocalStorageProvider;
    S3StorageProvider = s3.S3StorageProvider;
  });

  afterAll(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it('both providers declare uploadBuffer on the prototype (interface satisfied at runtime)', () => {
    expect(typeof LocalStorageProvider.prototype.uploadBuffer).toBe('function');
    expect(typeof S3StorageProvider.prototype.uploadBuffer).toBe('function');
  });

  describe('LocalStorageProvider.uploadBuffer', () => {
    it('writes the buffer to UPLOADS_DIR and returns a /uploads/<file> URL the IG adapter can use', async () => {
      const provider = new LocalStorageProvider();
      // JPEG-ish header so the bytes are a plausible padded image payload.
      const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
      const stored = await provider.uploadBuffer(bytes, 'image/jpeg', '.jpg');

      // The IG adapter reads stored.url and hands it to ensurePublicMediaUrl.
      expect(stored.url).toMatch(/^\/uploads\/igpad-[a-f0-9]+\.jpg$/);
      expect(stored.filename).toMatch(/^igpad-[a-f0-9]+\.jpg$/);
      expect(stored.size).toBe(bytes.length);
      expect(stored.mimeType).toBe('image/jpeg');

      // The file actually exists on disk with the exact bytes we passed —
      // Meta will fetch a real, non-empty image, not a 404.
      const onDisk = join(tmpDir, stored.filename);
      expect(existsSync(onDisk)).toBe(true);
      expect(readFileSync(onDisk)).toEqual(bytes);
    });

    it('passes a non-jpeg mime + extension through unchanged', async () => {
      const provider = new LocalStorageProvider();
      const bytes = Buffer.from('png-bytes-payload');
      const stored = await provider.uploadBuffer(bytes, 'image/png', '.png');
      expect(stored.mimeType).toBe('image/png');
      expect(stored.filename.endsWith('.png')).toBe(true);
      expect(stored.url.endsWith('.png')).toBe(true);
      expect(stored.size).toBe(bytes.length);
    });
  });
});
