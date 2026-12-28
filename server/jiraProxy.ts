// ブラウザから Jira を直接呼ぶと CORS で断られるので、画面と同じサーバーを通して読む。
// GET /api/jira?instance=<サイトの URL>&path=<API のパス>

const JIRA_CLOUD = /^[a-z0-9][a-z0-9-]*\.atlassian\.net$/;
const API_PATH = /^\/rest\/(api\/3|agile\/1\.0)\//;

const reply = (status: number, message: string) => Response.json({ message }, { status });

// 送り先を Jira の API に限る。どこへでも送れると、社内のサーバーへの入り口になる。
function targetUrl(instance: string, path: string, allowedHosts: string[]): URL | null {
  try {
    const site = new URL(instance);
    if (site.protocol !== 'https:' || site.port || site.username || site.password) return null;
    if (!JIRA_CLOUD.test(site.hostname) && !allowedHosts.includes(site.hostname)) return null;
    const url = new URL(path, site.origin);
    return url.origin === site.origin && API_PATH.test(url.pathname) ? url : null;
  } catch {
    return null;
  }
}

// extraHosts: *.atlassian.net のほかに許すホスト名（カンマ区切り）
export async function handleJiraProxy(request: Request, extraHosts = ''): Promise<Response> {
  if (request.method !== 'GET') return reply(405, 'GET だけ使えます');
  const query = new URL(request.url).searchParams;
  const allowed = extraHosts.split(',').map((h) => h.trim().toLowerCase()).filter(Boolean);
  const url = targetUrl(query.get('instance') ?? '', query.get('path') ?? '', allowed);
  if (!url) {
    return reply(400, 'Jira の URL は https://<サイト名>.atlassian.net の形で入力してください');
  }
  try {
    const upstream = await fetch(url, {
      headers: {
        Authorization: request.headers.get('authorization') ?? '',
        Accept: 'application/json',
      },
      redirect: 'manual',
    });
    if (upstream.status >= 300 && upstream.status < 400) {
      return reply(502, 'Jira が別の場所へ転送しました。URL を確認してください');
    }
    return new Response(upstream.body, {
      status: upstream.status,
      headers: {
        'Content-Type': upstream.headers.get('content-type') ?? 'application/json',
        'Cache-Control': 'no-store',
      },
    });
  } catch {
    return reply(502, 'Jira に接続できませんでした');
  }
}
