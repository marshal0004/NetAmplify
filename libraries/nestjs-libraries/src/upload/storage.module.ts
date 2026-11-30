// NetAmplify — StorageModule.
//
// Wires the IStorageProvider DI token to either LocalStorageProvider or
// S3StorageProvider at boot, based on the STORAGE_PROVIDER env var:
//   - "local" (default) → LocalStorageProvider (writes to UPLOADS_DIR)
//   - "s3"              → S3StorageProvider    (Backblaze B2 / Cloudflare R2 / Supabase)
//
// The "cloudflare" value (Postiz leftover in .env.example) is accepted as an
// alias for "s3" so existing configs don't break — the S3 provider works for
// R2 by setting S3_ENDPOINT=https://<account>.r2.cloudflarestorage.com.

import { Module } from '@nestjs/common';
import {
  IStorageProvider,
  STORAGE_PROVIDER,
} from './storage.interface';
import { LocalStorageProvider } from './local-storage.provider';
import { S3StorageProvider } from './s3-storage.provider';

function resolveProvider(): IStorageProvider {
  const kind = (process.env.STORAGE_PROVIDER || 'local').toLowerCase();
  if (kind === 's3' || kind === 'cloudflare') {
    return new S3StorageProvider();
  }
  return new LocalStorageProvider();
}

@Module({
  providers: [
    {
      provide: STORAGE_PROVIDER,
      useFactory: resolveProvider,
    },
    {
      // Also export the concrete class so controllers that inject it by
      // class (not token) still resolve. Prefer the STORAGE_PROVIDER token.
      provide: 'IStorageProvider',
      useFactory: resolveProvider,
    },
  ],
  exports: [STORAGE_PROVIDER, 'IStorageProvider'],
})
export class StorageModule {}
