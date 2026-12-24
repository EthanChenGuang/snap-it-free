import path from 'node:path';
import { defineConfig } from 'vitest/config';

const root = path.resolve(import.meta.dirname, '../../..');
export default defineConfig({
  root,
  test: { environment: 'node', include: ['.planning/quick/261224-funnel-logic/db-gate.test.ts'], testTimeout: 30_000 },
  resolve: { alias: { '@': root } },
});
