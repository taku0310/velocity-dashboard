import { readFileSync } from 'node:fs';
import type { Connect, Plugin } from 'vite';
import { createGitHub } from './github';
import { parseRepos } from './report';
import { createReporter } from './reporter';

// npm run dev と npm run preview に、GET /api/report を足す。
export function reportApi(token = ''): Plugin {
  const getReport = createReporter({
    repos: () => parseRepos(readFileSync('repos.json', 'utf8')),
    github: createGitHub({ token }),
  });
  const middleware: Connect.NextHandleFunction = async (req, res) => {
    const send = (status: number, body: unknown) => {
      res.statusCode = status;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify(body));
    };
    if (req.method !== 'GET') return send(405, { message: 'GET だけ使えます' });
    try {
      send(200, await getReport(new URL(req.url ?? '', 'http://localhost').searchParams.has('fresh')));
    } catch (e) {
      send(500, { message: (e as Error).message });
    }
  };
  return {
    name: 'report-api',
    configureServer: (server) => void server.middlewares.use('/api/report', middleware),
    configurePreviewServer: (server) => void server.middlewares.use('/api/report', middleware),
  };
}
