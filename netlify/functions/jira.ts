// Netlify の関数。/api/jira で動く。
import { handleJiraProxy } from '../../server/jiraProxy.js';

export default (request: Request): Promise<Response> =>
  handleJiraProxy(request, process.env.JIRA_ALLOWED_HOSTS);

export const config = { path: '/api/jira' };
