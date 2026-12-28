import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { jiraProxy } from './server/vitePlugin';

export default defineConfig(({ mode }) => ({
  plugins: [react(), jiraProxy(loadEnv(mode, process.cwd(), 'JIRA_').JIRA_ALLOWED_HOSTS)],
  server: {
    port: 5173,
    open: false,
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
}));
