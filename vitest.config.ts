import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'jsdom',
    include: [
      'lib/**/*.test.ts',
      'lib/admin/**/*.test.ts',
      'messages/**/*.test.ts',
      'hooks/**/*.test.ts',
      'app/api/admin/**/*.test.ts',
      'app/api/alerts/**/*.test.ts',
      'app/api/messages/**/*.test.ts',
      'app/api/cron/**/*.test.ts',
      'app/auth/**/*.test.ts',
      'app/api/contact/**/*.test.ts',
      'app/api/stripe/**/*.test.ts',
      'app/api/ugc/**/*.test.ts',
      'app/api/subscription/**/*.test.ts',
      'components/**/*.test.tsx',
    ],
  },
  resolve: {
    alias: {
      'next/font/google': path.resolve(__dirname, 'test/stubs/next-font-google.ts'),
      '@': path.resolve(__dirname, '.'),
    },
  },
});
