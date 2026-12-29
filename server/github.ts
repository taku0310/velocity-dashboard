// GitHub を読むだけの窓口。書き込みの口は持たない。

export class GitHubError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export interface GitHub {
  api<T>(path: string): Promise<T>;
  // そのコミットのファイルの中身。なければ null
  file(repo: string, commit: string, path: string): Promise<string | null>;
  // 同じ key なら前の結果を返す。コミットで決まる、変わらないものだけに使う
  once<T>(key: string, load: () => Promise<T>): Promise<T>;
}

function explain(response: Response): string {
  if (response.status === 401) return '.env の GITHUB_TOKEN が正しくないか、期限が切れています';
  if (response.headers.get('x-ratelimit-remaining') === '0' || response.status === 429) {
    const reset = Number(response.headers.get('x-ratelimit-reset'));
    const until = reset ? `${new Date(reset * 1000).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' })} 以降に` : 'しばらく待って';
    return `GitHub を読める回数の上限に達しました。${until}再取得するか、.env に GITHUB_TOKEN を入れてください`;
  }
  if (response.status === 404) return 'リポジトリが見つからないか、読む権限がありません。非公開なら .env に GITHUB_TOKEN を入れてください';
  return `GitHub が読み取りを断りました（${response.status}）`;
}

export const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/');

export function createGitHub({ token = '', fetch = globalThis.fetch }: { token?: string; fetch?: typeof globalThis.fetch } = {}): GitHub {
  const cache = new Map<string, Promise<unknown>>();
  const get = async (url: string): Promise<Response> => {
    try {
      return await fetch(url, {
        headers: { 'User-Agent': 'plan-drift-dashboard', ...(token && { Authorization: `Bearer ${token}` }) },
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new GitHubError('GitHub に接続できませんでした', 0);
    }
  };
  const once = <T>(key: string, load: () => Promise<T>): Promise<T> => {
    const known = cache.get(key) as Promise<T> | undefined;
    if (known) return known;
    const loading = load();
    cache.set(key, loading);
    loading.catch(() => cache.delete(key));
    return loading;
  };
  return {
    once,
    async api<T>(path: string) {
      const response = await get(`https://api.github.com/${path}`);
      if (!response.ok) throw new GitHubError(explain(response), response.status);
      return (await response.json()) as T;
    },
    file: (repo, commit, path) =>
      once(`file ${repo} ${commit} ${path}`, async () => {
        const response = await get(`https://raw.githubusercontent.com/${repo}/${commit}/${encodePath(path)}`);
        if (response.status === 404) return null;
        if (!response.ok) throw new GitHubError(explain(response), response.status);
        return response.text();
      }),
  };
}
