import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { reportApi } from './server/vitePlugin';

export default defineConfig(({ mode }) => ({
  plugins: [react(), reportApi(loadEnv(mode, process.cwd(), 'GITHUB_').GITHUB_TOKEN)],
  server: {
    port: 5173,
    open: false,
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
}));
