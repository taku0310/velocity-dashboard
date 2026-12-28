import type { Connect, Plugin } from 'vite';
import { handleJiraProxy } from './jiraProxy';

// npm run dev と npm run preview で、/api/jira を中継する。
export function jiraProxy(extraHosts = ''): Plugin {
  const middleware: Connect.NextHandleFunction = async (req, res) => {
    const response = await handleJiraProxy(
      new Request(`http://localhost/api/jira${(req.url ?? '').replace(/^\/(?=\?|$)/, '')}`, {
        method: req.method,
        headers: { Authorization: req.headers.authorization ?? '' },
      }),
      extraHosts,
    );
    res.statusCode = response.status;
    response.headers.forEach((value, key) => res.setHeader(key, value));
    res.end(Buffer.from(await response.arrayBuffer()));
  };
  return {
    name: 'jira-proxy',
    configureServer: (server) => void server.middlewares.use('/api/jira', middleware),
    configurePreviewServer: (server) => void server.middlewares.use('/api/jira', middleware),
  };
}
