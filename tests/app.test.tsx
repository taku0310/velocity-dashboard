import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import type { LinkedDrift, PlanReport, Report } from '../shared/report';

const drift = (id: string, over: Partial<LinkedDrift> = {}): LinkedDrift => ({
  id, between: 'spec-plan', title: `題 ${id}`, suggestion: `直し方 ${id}`,
  evidence: [
    { side: 'spec', path: 'docs/spec.md', line: 4, quote: 'Mac用', url: 'https://github.com/o/r/blob/a/docs/spec.md?plain=1#L4' },
    { side: 'plan', path: 'docs/plan.md', line: 9, quote: 'Windows用', url: 'https://github.com/o/r/blob/a/docs/plan.md?plain=1#L9' },
  ],
  ...over,
});
const plan = (title: string, over: Partial<PlanReport> = {}): PlanReport => ({
  repo: 'o/r', path: `docs/superpowers/plans/${title}.md`, url: 'https://github.com/o/r', title, ref: { sha: 'a' }, done: 3, total: 5,
  status: 'clean', checkedAt: '2026-12-28T16:00:00Z', open: [], accepted: [], unverified: [], staleReasons: [], recordErrors: [], ...over,
});
const report = (plans: PlanReport[], over: Partial<Report> = {}): Report => ({ fetchedAt: '2026-12-29T00:00:00Z', plans, failures: [], empty: [], ...over });
const serve = (...bodies: (Report | { message: string } | Error)[]) => {
  const fetch = vi.fn(async (_url: string) => {
    const body = bodies.length > 1 ? bodies.shift()! : bodies[0];
    if (body instanceof Error) throw body;
    return new Response(JSON.stringify(body), { status: 'message' in body ? 500 : 200 });
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
};
const show = async (value: Report) => {
  serve(value);
  render(<App />);
  await screen.findByRole('list', { name: 'プラン' });
};
const row = (title: string) => screen.getByRole('heading', { name: title }).closest('li')!;

describe('プランの一覧', () => {
  it('件数をまとめ、サーバーの順に並べる', async () => {
    await show(report([
      plan('甲', { status: 'drift', open: [drift('D1'), drift('D2')], staleReasons: ['x が変わりました'] }),
      plan('乙', { status: 'stale', staleReasons: ['docs/spec.md が変わりました'] }),
      plan('丙', { status: 'unchecked', checkedAt: null }),
      plan('丁'),
    ]));
    expect(screen.getByRole('status').textContent).toBe('差分 2件確認が古い 2件未確認 1件');
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['甲', '乙', '丙', '丁']);
  });

  it('差分に、どことどこの食い違いか、根拠とリンク、直し方を出す', async () => {
    await show(report([plan('甲', { status: 'drift', open: [drift('D1')] })]));
    const item = within(row('甲'));
    expect(item.getByText('差分 1件')).toBeTruthy();
    expect(item.getByText('題 D1').closest('summary')!.textContent).toContain('設計≠プラン');
    expect(item.getByRole('link', { name: 'docs/plan.md:9', hidden: true }).getAttribute('href')).toBe('https://github.com/o/r/blob/a/docs/plan.md?plain=1#L9');
    expect(item.getByText('Windows用')).toBeTruthy();
    expect(item.getByText('直し方 D1')).toBeTruthy();
  });

  it('差分のあるプランだけを、はじめから開く', async () => {
    await show(report([plan('甲', { status: 'drift', open: [drift('D1')] }), plan('丁')]));
    expect(row('甲').querySelector('details')!.open).toBe(true);
    expect(row('丁').querySelector('details')!.open).toBe(false);
  });

  it('確認が古い理由を出し、差分なしとは言わない', async () => {
    await show(report([plan('乙', { status: 'stale', staleReasons: ['docs/spec.md が変わりました'] })]));
    expect(row('乙').textContent).toContain('確認が古い');
    expect(row('乙').textContent).toContain('docs/spec.md が変わりました');
    expect(row('乙').textContent).not.toContain('差分なし');
  });

  it('未確認のプランに、チェックの数と、記録が使えない理由を出す', async () => {
    await show(report([plan('丙', { status: 'unchecked', checkedAt: null, recordErrors: ['commit は40桁のコミットにしてください'] })]));
    expect(row('丙').textContent).toContain('未確認');
    expect(row('丙').textContent).toContain('チェック 3/5');
    expect(row('丙').textContent).toContain('commit は40桁');
    expect(row('丙').textContent).not.toContain('差分なし');
  });

  it('差分なしのプランに、確認した日（日本時間）を出す', async () => {
    await show(report([plan('丁')]));
    expect(row('丁').textContent).toContain('差分なし');
    expect(row('丁').textContent).toContain('12/29に確認');
  });

  it('意図した差分は件数と理由、確かめていないことは件数と中身を出す', async () => {
    await show(report([plan('丁', { accepted: [drift('D1', { accepted: { reason: '実機に合わせた', date: '2026-12-29' } })], unverified: ['実機では試していない'] })]));
    expect(row('丁').textContent).toContain('意図した差分 1件');
    expect(row('丁').textContent).toContain('実機に合わせた');
    expect(row('丁').textContent).toContain('確かめていないこと 1件');
    expect(row('丁').textContent).toContain('実機では試していない');
  });

  it('PR の版なら、PR へのリンクを出す', async () => {
    await show(report([plan('甲', { ref: { sha: 'a', pr: { number: 2, title: 't', url: 'https://github.com/o/r/pull/2', branch: 'work' } } })]));
    expect(within(row('甲')).getByRole('link', { name: 'PR 2（work）', hidden: true }).getAttribute('href')).toBe('https://github.com/o/r/pull/2');
  });
});

describe('読み取り', () => {
  it('読めないリポジトリと、プランのないリポジトリを知らせる', async () => {
    await show(report([plan('丁')], { failures: [{ repo: 'o/x', reason: '見つからない' }], empty: ['o/y'] }));
    expect(screen.getByRole('alert').textContent).toContain('o/x');
    expect(screen.getByRole('alert').textContent).toContain('見つからない');
    expect(screen.getByText(/o\/y/).textContent).toContain('プランがありません');
  });

  it('再取得では読み直しを頼み、失敗したら前の一覧を残して理由を出す', async () => {
    const fetch = serve(report([plan('丁')]), new TypeError('x'));
    render(<App />);
    await screen.findByRole('heading', { name: '丁' });
    expect(fetch.mock.calls[0][0]).toBe('/api/report');
    fireEvent.click(screen.getByRole('button', { name: '再取得' }));
    await screen.findByRole('alert');
    expect(fetch.mock.calls[1][0]).toBe('/api/report?fresh');
    expect(row('丁')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('npm run dev');
  });

  it('設定の誤りなど、サーバーの理由をそのまま出す', async () => {
    serve({ message: 'repos.json が JSON として読めません' });
    render(<App />);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('repos.json'));
    expect(screen.queryByText(/差分なし/)).toBeNull();
  });
});
