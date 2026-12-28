import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// 日付のずれは UTC では見つからないので、日本時間で動かす。
process.env.TZ = 'Asia/Tokyo';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    environmentOptions: { jsdom: { url: 'http://localhost/' } },
    include: ['tests/**/*.test.{ts,tsx}'],
    setupFiles: ['tests/setup.ts'],
  },
});
