// Vitest config for web-app unit tests (apps/web is NOT in the root
// vitest.config.ts include list). Node env, no CSS, same alias rules.
import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'apps/web/src'),
    },
  },
  css: { postcss: false },
  test: {
    environment: 'node',
    include: ['apps/web/src/lib/best-times.test.ts'],
    globals: true,
    testTimeout: 10000,
  },
});
