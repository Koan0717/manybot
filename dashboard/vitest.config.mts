import { defineConfig } from 'vitest/config';
import path from 'node:path';

// 画面を jsdom の上で描画して確かめるテスト（npm test）。
export default defineConfig({
  esbuild: { jsx: 'automatic' },
  resolve: { alias: { '@': path.resolve(__dirname, 'src') } },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['./src/test/setup.ts'],
  },
});
