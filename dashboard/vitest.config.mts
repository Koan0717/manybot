import { defineConfig } from 'vitest/config';
import path from 'node:path';

// 画面を jsdom の上で描画して確かめるテスト（npm test）。
export default defineConfig({
  esbuild: { jsx: 'automatic' },
  resolve: { alias: { '@': path.resolve(__dirname, 'src') } },
  test: {
    environment: 'jsdom',
    // 日時の表示を日本時間でそろえる
    env: { TZ: 'Asia/Tokyo' },
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['./src/test/setup.ts'],
  },
});
