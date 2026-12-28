// 画面を通した試験。番号は、レビューの指摘の番号。
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import App from '../src/App';
import { rawIssue, stubJira, type FakeJira } from './fakeJira';

const day = 86_400_000;
const iso = (offsetDays: number) => new Date(Date.now() + offsetDays * day).toISOString();
const activeSprint = { id: 7, name: 'Real Sprint', state: 'active', startDate: iso(-3), endDate: iso(10) };

async function login(site = 'https://a.atlassian.net', email = 'a@example.com') {
  fireEvent.change(screen.getByPlaceholderText('https://your-domain.atlassian.net'), { target: { value: site } });
  fireEvent.change(screen.getByPlaceholderText('you@example.com'), { target: { value: email } });
  fireEvent.change(screen.getByPlaceholderText('••••••••'), { target: { value: 'token' } });
  fireEvent.change(screen.getByPlaceholderText('例: 123'), { target: { value: '1' } });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'ログイン' }));
  });
}

async function openMock() {
  render(<App />);
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'モックデータで試す' }));
  });
  await screen.findByText('Sprint 24');
}

const tab = (name: string) => fireEvent.click(screen.getByText(name, { selector: 'button *, button' }).closest('button')!);
const field = (label: string) =>
  screen.getByText(label, { selector: 'label' }).parentElement!.querySelector('input, select') as HTMLInputElement;
const importJson = async (data: unknown) => {
  const input = document.querySelector('input[type=file]')!;
  const file = { text: async () => JSON.stringify(data) };
  await act(async () => {
    fireEvent.change(input, { target: { files: [file] } });
  });
};
const real = (over: Partial<FakeJira> = {}) =>
  stubJira({ sprints: [activeSprint], issues: { 7: [rawIssue('REAL-1')] }, ...over });

describe('Jira にログインしたとき', () => {
  it('1, 2, 3: 本物のスプリントと課題を表示する', async () => {
    real();
    render(<App />);
    await login();
    expect(await screen.findByText('Real Sprint')).toBeTruthy();
    expect(screen.queryByText('Sprint 24')).toBeNull();
    tab('課題管理');
    expect(await screen.findByText('REAL-1')).toBeTruthy();
  });

  it('4: 前の人の編集も取得済みデータも、次の人に見せない', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const jira = real({ issues: { 7: [rawIssue('SECRET-1')] } });
    render(<App />);
    await login();
    await screen.findByText('Real Sprint');
    tab('課題管理');
    fireEvent.click(await screen.findByText('SECRET-1'));
    fireEvent.change(field('タイトル *'), { target: { value: '社外秘' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(await screen.findByText('社外秘')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'ログアウト' }));
    expect(JSON.stringify({ ...localStorage })).not.toContain('SECRET-1');

    jira.issues = { 7: [rawIssue('B-1')] };
    await login('https://b.atlassian.net', 'b@example.com');
    expect(await screen.findByText('B-1')).toBeTruthy();
    expect(screen.queryByText('SECRET-1')).toBeNull();
  });

  it('4: ログアウトせずに閉じた人の編集も、別のアカウントには見せない', async () => {
    real({ issues: { 7: [rawIssue('SECRET-1')] } });
    const first = render(<App />);
    await login();
    await screen.findByText('Real Sprint');
    tab('課題管理');
    fireEvent.click(await screen.findByText('SECRET-1'));
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    await screen.findByText(/ローカル編集が保存/);
    first.unmount();
    sessionStorage.clear();

    real({ issues: { 7: [rawIssue('B-1')] } });
    render(<App />);
    await login('https://a.atlassian.net', 'b@example.com');
    expect(await screen.findByText('B-1')).toBeTruthy();
    expect(screen.queryByText('SECRET-1')).toBeNull();
  });

  it('1, 23: 再取得で、キャッシュを使わずに最新のデータへ替える', async () => {
    const jira = real();
    render(<App />);
    await login();
    await screen.findByText('Real Sprint');
    tab('課題管理');
    await screen.findByText('REAL-1');
    jira.issues = { 7: [rawIssue('REAL-2')] };
    await act(async () => {
      fireEvent.click(screen.getByTitle('データを再取得'));
    });
    expect(await screen.findByText('REAL-2')).toBeTruthy();
    expect(screen.queryByText('REAL-1')).toBeNull();
  });

  it('24: 再取得の失敗を知らせ、取得済みの本物のデータは残す', async () => {
    const jira = real();
    render(<App />);
    await login();
    await screen.findByText('Real Sprint');
    jira.failWith = 401;
    await act(async () => {
      fireEvent.click(screen.getByTitle('データを再取得'));
    });
    expect(await screen.findByText(/401/)).toBeTruthy();
    expect(screen.getByText('Real Sprint')).toBeTruthy();
  });

  it('4: 取得に失敗して出したモックデータの編集で、本物のデータを置き換えない', async () => {
    const jira = real();
    const first = render(<App />);
    await login();
    await screen.findByText('Real Sprint');
    first.unmount();
    localStorage.clear();
    jira.failWith = 500;
    const second = render(<App />);
    await screen.findByText('Sprint 24');
    tab('課題管理');
    fireEvent.click((await screen.findAllByText(/^ECOM-/))[0]);
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    second.unmount();
    jira.failWith = undefined;
    render(<App />);
    expect(await screen.findByText('Real Sprint')).toBeTruthy();
  });
});

describe('モックデータの画面', () => {
  it('以前の形式で保存した編集を引き継ぎ、ログアウトで消す', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const old = { id: 's', name: 'Old Edit', startDate: iso(-1), endDate: iso(1), issues: [{ id: 'P', title: 'p', parentId: 'P' }] };
    localStorage.setItem('velocity-dashboard-dataset-v1', JSON.stringify([old]));
    render(<App />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'モックデータで試す' }));
    });
    expect(await screen.findByText('Old Edit')).toBeTruthy();
    tab('ガント');
    expect((await screen.findAllByText('P')).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'ログアウト' }));
    expect(Object.keys(localStorage).filter((k) => k.includes('dataset'))).toEqual([]);
  });

  it('20: 最新のスプリントを開く', async () => {
    await openMock();
    expect(screen.getByText('Sprint 24').className).toContain('bg-blue-600');
  });

  it('6, 7: 課題の追加は、保存したときだけ増え、続けて追加しても画面が開く', async () => {
    await openMock();
    tab('課題管理');
    const add = () => fireEvent.click(screen.getByRole('button', { name: /課題を追加/ }));
    for (let n = 1; n <= 2; n++) {
      add();
      expect(screen.getByRole('heading', { name: '課題を追加' })).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'キャンセル' }));
      expect(screen.queryByText(/^LOCAL-/)).toBeNull();
    }
    for (let n = 1; n <= 2; n++) {
      add();
      fireEvent.change(field('ID *'), { target: { value: `NEW-${n}` } });
      fireEvent.change(field('タイトル *'), { target: { value: `追加${n}` } });
      fireEvent.click(screen.getByRole('button', { name: '保存' }));
      expect(await screen.findByText(`NEW-${n}`)).toBeTruthy();
    }
  });

  it('7: スプリントの追加も、取り消せば増えない', async () => {
    await openMock();
    fireEvent.click(screen.getByRole('button', { name: '新規スプリント' }));
    fireEvent.click(screen.getByRole('button', { name: 'キャンセル' }));
    expect(screen.queryByText('Sprint 7')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '新規スプリント' }));
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    expect((await screen.findByText('Sprint 7')).className).toContain('bg-blue-600');
  });

  it('8: 別のスプリントにあるエピックの下に、課題をまとめる', async () => {
    await openMock();
    fireEvent.click(screen.getByText('Sprint 24'));
    for (const name of ['進捗', '課題管理']) {
      tab(name);
      expect(screen.getAllByText('EPIC').length).toBeGreaterThan(0);
    }
  });

  it('5: ほかの課題と同じ ID にはできない', async () => {
    await openMock();
    tab('課題管理');
    fireEvent.click(screen.getByText('Sprint 24'));
    fireEvent.click(screen.getAllByText('ECOM-1501')[0]);
    fireEvent.change(field('ID *'), { target: { value: 'ECOM-1502' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(screen.getByText(/すでに使われています/)).toBeTruthy();
  });

  it('18: エピックを作れて、既存のエピックの種類が正しく出る', async () => {
    await openMock();
    tab('ガント');
    const row = screen.getByText('EPIC-1').closest('div[class*="flex items-center py-1.5"]') as HTMLElement;
    fireEvent.click(within(row).getByRole('button'));
    expect(field('タイプ').value).toBe('Epic');
    expect(screen.queryByText('エピック', { selector: 'label' })).toBeNull();
    fireEvent.change(field('タイプ'), { target: { value: 'Task' } });
    expect(screen.getByText('エピック', { selector: 'label' })).toBeTruthy();
  });

  it('21: 最後のスプリントを消しても、追加や破棄ができる', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await openMock();
    await importJson([{ id: 's', name: 'Only', startDate: iso(-1), endDate: iso(1), issues: [] }]);
    fireEvent.doubleClick(await screen.findByText('Only'));
    fireEvent.click(screen.getByRole('button', { name: '削除' }));
    expect(confirm).toHaveBeenCalled();
    expect(screen.getByText('Only')).toBeTruthy();
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByRole('button', { name: '削除' }));
    expect(await screen.findByText(/スプリントがありません/)).toBeTruthy();
    expect(screen.getByRole('button', { name: '新規スプリント' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '編集を破棄' }));
    expect(await screen.findByText('Sprint 24')).toBeTruthy();
  });

  it('22: 項目の欠けたファイルは補い、壊れたファイルは理由を出して断る', async () => {
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
    await openMock();
    const base = { id: 's', name: 'Imported', startDate: iso(-1), endDate: iso(1) };
    await importJson([{ ...base, issues: [{ id: 'I-1', title: 't', labels: 3 }] }]);
    expect(alert).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Sprint 24')).toBeTruthy();
    await importJson([{ ...base, issues: [{ id: 'I-1', title: 't' }] }]);
    expect(await screen.findByText('Imported')).toBeTruthy();
    expect(alert).toHaveBeenCalledTimes(1);
  });

  it('9: 絞り込むと、課題数もポイントも絞り込んだ分になる', async () => {
    await openMock();
    const issues = [
      { id: 'A', title: 'a', points: 8, status: 'Done', completionDate: iso(-1), assignee: '田中' },
      { id: 'B', title: 'b', points: 5, status: 'To Do', assignee: '佐藤' },
    ];
    await importJson([{ id: 's', name: 'F', startDate: iso(-3), endDate: iso(3), issues }]);
    expect(await screen.findByText('8 / 13pt')).toBeTruthy();
    const select = screen.getAllByRole('combobox').find((s) => within(s).queryByText('田中'))!;
    fireEvent.change(select, { target: { value: '田中' } });
    await waitFor(() => expect(screen.getByText('8 / 8pt')).toBeTruthy());
    expect(screen.getByText('1 / 1件')).toBeTruthy();
  });

  it('12: 2つのスプリントにある課題は、両方が変わり、開いたスプリントからだけ消える', async () => {
    await openMock();
    const p = { id: 'P-1', title: 'p', points: 3 };
    await importJson([
      { id: 's1', name: 'S1', startDate: iso(-20), endDate: iso(-7), issues: [p] },
      { id: 's2', name: 'S2', startDate: iso(-6), endDate: iso(7), issues: [p] },
    ]);
    tab('課題管理');
    fireEvent.click(await screen.findByText('S1'));
    fireEvent.click(screen.getByText('P-1'));
    fireEvent.change(field('タイトル *'), { target: { value: '変更後' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(await screen.findByText('変更後')).toBeTruthy();
    fireEvent.click(screen.getByText('S2'));
    expect(await screen.findByText('変更後')).toBeTruthy();
    fireEvent.click(screen.getByText('P-1'));
    fireEvent.click(screen.getByRole('button', { name: '削除' }));
    expect(screen.queryByText('P-1')).toBeNull();
    fireEvent.click(screen.getByText('S1'));
    expect(await screen.findByText('P-1')).toBeTruthy();
  });
});

describe('VITE_USE_MOCK_FALLBACK=false', () => {
  it('24: 最初の取得の失敗を知らせ、再試行できる', async () => {
    vi.stubEnv('VITE_USE_MOCK_FALLBACK', 'false');
    vi.resetModules();
    const { default: Strict } = await import('../src/App');
    const jira = real();
    render(<Strict />);
    const original = globalThis.fetch;
    vi.stubGlobal('fetch', async (url: string) => {
      if (decodeURIComponent(url).includes('/rest/agile/')) jira.failWith = 404;
      return original(url);
    });
    await login();
    expect(await screen.findByText(/404/)).toBeTruthy();
    vi.stubGlobal('fetch', original);
    jira.failWith = undefined;
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '再試行' }));
    });
    expect(await screen.findByText('Real Sprint')).toBeTruthy();
  });
});
