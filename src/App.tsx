import { useCallback, useEffect, useState } from 'react';
import type { Report } from '../shared/report';
import { PlanRow } from './components/PlanRow';

async function loadReport(fresh: boolean): Promise<Report> {
  const response = await fetch(fresh ? '/api/report?fresh' : '/api/report').catch(() => null);
  if (!response) throw new Error('手元のサーバーにつながりません。npm run dev が動いているか確かめてください');
  const body = await response.json().catch(() => null);
  if (!response.ok || !body) throw new Error(body?.message ?? '読み取り口がありません。npm run dev で開いてください');
  return body as Report;
}

export default function App() {
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (fresh: boolean) => {
    setLoading(true);
    try {
      setReport(await loadReport(fresh));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => void load(false), [load]);

  const plans = report?.plans ?? [];
  const totals = [
    { label: '差分', count: plans.reduce((n, p) => n + p.open.length, 0), tone: 'text-mark' },
    { label: '確認が古い', count: plans.filter((p) => p.staleReasons.length > 0).length, tone: '' },
    { label: '未確認', count: plans.filter((p) => p.status === 'unchecked').length, tone: '' },
  ];
  const problems = [...(error ? [{ repo: '', reason: error }] : []), ...(report?.failures ?? [])];

  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">プラン差分</h1>
          <p className="mt-1 text-muted">設計、プラン、実装の食い違い</p>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void load(true)}
          className="rounded bg-ink px-4 py-2 font-bold text-white hover:bg-spec disabled:opacity-60"
        >
          {loading ? '読み取り中' : '再取得'}
        </button>
      </header>

      {report && (
        <p role="status" className="mt-6 flex flex-wrap gap-x-8 gap-y-1 text-xl">
          {totals.map(({ label, count, tone }) => (
            <span key={label} className={count > 0 ? `font-bold ${tone}` : 'text-muted'}>{`${label} ${count}件`}</span>
          ))}
        </p>
      )}

      {problems.length > 0 && (
        <ul role="alert" className="mt-6 space-y-1 border-l-4 border-mark bg-white px-5 py-3">
          {problems.map((p) => <li key={p.repo + p.reason}>{p.repo && <strong className="mr-3">{p.repo}</strong>}{p.reason}</li>)}
        </ul>
      )}

      {plans.length > 0 && <ul aria-label="プラン" className="mt-6 space-y-3">{plans.map((p) => <PlanRow key={`${p.repo}/${p.path}`} plan={p} />)}</ul>}

      {report && report.empty.length > 0 && (
        <p className="mt-6 text-sm text-muted">{report.empty.join('、')} には、docs/superpowers/plans/ のプランがありません。</p>
      )}
    </main>
  );
}
