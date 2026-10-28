import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
      'server-only': path.resolve(__dirname, 'tests/setup/empty.ts'),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    globalSetup: ['tests/setup/global.ts'],
    env: {
      DATABASE_URL: 'postgres://ecotrack:ecotrack@localhost:5432/ecotrack_test',
      SESSION_SECRET: 'test-secret-test-secret-test-secret-123456',
      APP_URL: 'http://localhost:9002',
    },
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 120000,
  },
});
