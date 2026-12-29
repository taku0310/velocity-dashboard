import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// 日付の表示を、使う場所と同じ日本時間で確かめる。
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
