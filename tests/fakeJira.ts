import { vi } from 'vitest';

export interface FakeIssue {
  key: string;
  fields: Record<string, unknown>;
}

export interface FakeJira {
  sprints: Array<Record<string, unknown>>;
  issues: Record<string, FakeIssue[]>;
  estimation?: unknown;
  fields?: Array<{ id: string; name: string }>;
  failWith?: number;
  requests: string[];
}

export function rawIssue(key: string, fields: Record<string, unknown> = {}): FakeIssue {
  return {
    key,
    fields: {
      summary: `title ${key}`,
      status: { name: 'To Do', statusCategory: { key: 'new' } },
      issuetype: { name: 'Task', hierarchyLevel: 0 },
      ...fields,
    },
  };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

// Jira Cloud の代わり。ブラウザからの直接の呼び出しは CORS で失敗し、同じオリジンの中継だけが通る。
export function stubJira(init: Partial<FakeJira>): FakeJira {
  const jira: FakeJira = { sprints: [], issues: {}, requests: [], ...init };
  vi.stubGlobal('fetch', async (input: string) => {
    if (!input.startsWith('/api/jira?')) throw new TypeError('Failed to fetch');
    const path = new URLSearchParams(input.slice(input.indexOf('?'))).get('path')!;
    jira.requests.push(path);
    if (jira.failWith) return json({}, jira.failWith);
    const url = new URL(path, 'https://x.atlassian.net');
    const q = url.searchParams;
    if (url.pathname === '/rest/api/3/myself') return json({ accountId: 'me' });
    if (url.pathname === '/rest/api/3/field') return json(jira.fields ?? []);
    if (url.pathname.endsWith('/configuration')) {
      return json({ estimation: jira.estimation ?? { type: 'field', field: { fieldId: 'customfield_10016' } } });
    }
    if (/^\/rest\/agile\/1\.0\/board\/[^/]+\/sprint$/.test(url.pathname)) {
      const at = Number(q.get('startAt') ?? 0);
      const values = jira.sprints.slice(at, at + 50);
      return json({ values, isLast: at + 50 >= jira.sprints.length });
    }
    if (url.pathname === '/rest/api/3/search/jql') {
      const id = /sprint = (\d+)/.exec(q.get('jql')!)![1];
      const all = jira.issues[id] ?? [];
      const at = Number(q.get('nextPageToken') ?? 0);
      const next = at + 100;
      return json({
        issues: all.slice(at, next),
        ...(next < all.length ? { nextPageToken: String(next), isLast: false } : { isLast: true }),
      });
    }
    return json({}, 410);
  });
  return jira;
}
