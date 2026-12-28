// Vercel の関数。/api/jira で動く。
import { handleJiraProxy } from '../server/jiraProxy.js';

export function GET(request: Request): Promise<Response> {
  return handleJiraProxy(request, process.env.JIRA_ALLOWED_HOSTS);
}
