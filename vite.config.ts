import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readToken } from './server/token';
import { reportApi } from './server/vitePlugin';

export default defineConfig({
  plugins: [react(), reportApi(readToken('.env'))],
  server: {
    port: 5173,
    open: false,
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
});
