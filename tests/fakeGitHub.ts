import { createHash } from 'node:crypto';

const sha1 = (text: string) => createHash('sha1').update(text).digest('hex');
export const sha = (name: string) => sha1(`commit ${name}`);

export type Files = Record<string, string | { submodule: string }>;
export interface FakeRepo {
  commits: Record<string, Files>;
  head: string;
  pulls?: { number: number; head: string; changed: string[]; fork?: boolean }[];
}

// api.github.com と raw.githubusercontent.com の、使うところだけの代わり。
export function fakeGitHub(repos: Record<string, FakeRepo>) {
  const calls: { url: string; auth: string | null }[] = [];
  const json = (body: unknown, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers });
  const fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    calls.push({ url: url.href, auth: new Headers(init?.headers).get('authorization') });
    const [first, second, third, ...rest] = decodeURIComponent(url.pathname).slice(1).split('/');
    const raw = url.hostname === 'raw.githubusercontent.com';
    const name = raw ? `${first}/${second}` : `${second}/${third}`;
    const repo = repos[name];
    if (!repo) return json({ message: 'Not Found' }, 404);
    const at = (id: string) => Object.entries(repo.commits).find(([c]) => sha(c) === id)?.[1];
    if (raw) {
      const file = at(third)?.[rest.join('/')];
      return typeof file === 'string' ? new Response(file) : new Response('404', { status: 404 });
    }
    const path = rest.join('/');
    if (path === 'commits/HEAD') return json({ sha: sha(repo.head) });
    if (path === 'pulls') {
      return json((repo.pulls ?? []).map((p) => ({
        number: p.number, title: `PR ${p.number}`, html_url: `https://github.com/${name}/pull/${p.number}`,
        head: { sha: sha(p.head), ref: `branch-${p.number}`, repo: { full_name: p.fork ? 'other/fork' : name } }, base: { sha: sha(repo.head) },
      })));
    }
    if (path.startsWith('pulls/')) {
      const pull = repo.pulls?.find((p) => p.number === Number(rest[1]));
      return json(url.searchParams.get('page') === '1' ? pull?.changed.map((filename) => ({ filename })) : []);
    }
    const files = path.startsWith('git/trees/') ? at(rest[2]) : undefined;
    if (!files) return json({ message: 'Not Found' }, 404);
    return json({
      truncated: false,
      tree: Object.entries(files).map(([p, f]) => (typeof f === 'string' ? { path: p, type: 'blob', sha: sha1(f) } : { path: p, type: 'commit', sha: f.submodule })),
    });
  };
  return { fetch, calls };
}
