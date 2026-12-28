import { describe, expect, it } from 'vitest';
import { JiraApiService } from '../src/services/jiraApi';
import { rawIssue, stubJira } from './fakeJira';

const creds = { instanceUrl: 'https://x.atlassian.net', email: 'a@example.com', token: 't', boardId: '1' };
const load = async () => new JiraApiService(creds).fetchSprintsWithIssues();
const s = (id: number, start: string, end: string, over = {}) => ({
  id, name: `S${id}`, state: 'closed', startDate: `${start}T00:00:00.000Z`, endDate: `${end}T00:00:00.000Z`, ...over,
});
const done = (key: string, resolutiondate: string | undefined, points: number) =>
  rawIssue(key, {
    status: { name: 'Done', statusCategory: { key: 'done' } }, resolutiondate, customfield_10016: points,
  });
const typed = (name: string) => rawIssue(name, { issuetype: { name } });

describe('JiraApiService', () => {
  it('10: 全ページを読み、最新の6スプリントを古い順に返す', async () => {
    const sprints = Array.from({ length: 81 }, (_, i) => {
      const start = new Date(Date.UTC(2020, 0, 1 + i * 14));
      return { id: i + 1, name: `S${i + 1}`, state: 'closed', startDate: start.toISOString(), endDate: new Date(+start + 13 * 864e5).toISOString() };
    });
    stubJira({ sprints, issues: { 81: Array.from({ length: 130 }, (_, i) => rawIssue(`P-${i}`)) } });
    const { sprints: got } = await load();
    expect(got.map((x) => x.id)).toEqual(['76', '77', '78', '79', '80', '81']);
    expect(got[5].issues).toHaveLength(130);
  });

  it('11: 持ち越した課題は、終わったスプリントだけで数える', async () => {
    const story = done('P-1', '2026-01-20T03:00:00.000Z', 8);
    stubJira({ sprints: [s(1, '2026-01-01', '2026-01-14'), s(2, '2026-01-15', '2026-01-28')], issues: { 1: [story], 2: [story] } });
    const { sprints } = await load();
    expect(sprints.map((x) => x.completedPoints)).toEqual([0, 8]);
    expect(sprints.map((x) => x.burndown.at(-1)!.remaining)).toEqual([8, 0]);
  });

  it('11: 予定日を過ぎてから、閉じる前に終わった課題は数える', async () => {
    const late = done('P-1', '2026-01-15T03:00:00.000Z', 5);
    stubJira({ sprints: [s(1, '2026-01-01', '2026-01-14', { completeDate: '2026-01-16T00:00:00.000Z' })], issues: { 1: [late] } });
    const { sprints } = await load();
    expect(sprints[0].completedPoints).toBe(5);
    expect(sprints[0].burndown.at(-1)!.remaining).toBe(0);
  });

  it('11: 解決日を使わない運用では、状態の変わった日で数える', async () => {
    const i = done('P-1', undefined, 5);
    i.fields.statuscategorychangedate = '2026-01-20T03:00:00.000Z';
    stubJira({ sprints: [s(1, '2026-01-01', '2026-01-14')], issues: { 1: [i] } });
    expect((await load()).sprints[0].completedPoints).toBe(0);
  });

  it('15: 状態は、名前でなく分類で決める', async () => {
    const st = (name: string, key: string) => rawIssue(name, { status: { name, statusCategory: { key } } });
    stubJira({
      sprints: [s(1, '2026-01-01', '2026-01-14')],
      issues: { 1: [st('解決済み', 'done'), st('Not done', 'new'), st('開発中', 'indeterminate'), st('In Review', 'indeterminate')] },
    });
    expect((await load()).sprints[0].issues.map((i) => i.status)).toEqual(['Done', 'To Do', 'In Progress', 'Review']);
  });

  it('16: ポイントの項目は、ボードの設定から決める', async () => {
    stubJira({
      sprints: [s(1, '2026-01-01', '2026-01-14')],
      issues: { 1: [rawIssue('P-1', { customfield_10026: 3 })] },
      estimation: { type: 'field', field: { fieldId: 'customfield_10026' } },
    });
    expect((await load()).sprints[0].plannedPoints).toBe(3);
  });

  it('16: ボードの設定で決まらなければ項目名で探し、なければ知らせる', async () => {
    const jira = stubJira({
      sprints: [s(1, '2026-01-01', '2026-01-14')],
      issues: { 1: [rawIssue('P-1', { customfield_2: 3 })] },
      estimation: { type: 'field', field: { fieldId: 'timeoriginalestimate' } },
      fields: [{ id: 'customfield_2', name: 'Story point estimate' }],
    });
    const found = await load();
    expect(found.sprints[0].plannedPoints).toBe(3);
    expect(found.warning).toBeNull();
    localStorage.clear();
    jira.fields = [];
    expect((await load()).warning).toMatch(/ストーリーポイント/);
  });

  it('17: 日本語の種類と、エピック・親課題を読む', async () => {
    const epic = { key: 'E-1', fields: { summary: '決済', issuetype: { name: 'エピック', hierarchyLevel: 1 }, status: { name: '進行中', statusCategory: { key: 'indeterminate' } } } };
    const story = rawIssue('P-1', { parent: epic });
    const sub = rawIssue('P-2', { parent: { key: 'P-1', fields: { summary: '', issuetype: { name: 'ストーリー', hierarchyLevel: 0 } } } });
    stubJira({
      sprints: [s(1, '2026-01-01', '2026-01-14'), s(2, '2026-01-15', '2026-01-28')],
      issues: { 1: [typed('バグ'), typed('改善'), typed('ストーリー')], 2: [story, sub] },
    });
    const { sprints } = await load();
    expect(sprints[0].issues.slice(0, 3).map((i) => i.type)).toEqual(['Bug', 'Improvement', 'Feature']);
    expect(sprints[0].issues[3]).toMatchObject({ id: 'E-1', title: '決済', type: 'Epic', status: 'In Progress', points: 0 });
    expect(sprints[1].issues[0].epicId).toBe('E-1');
    expect(sprints[1].issues[1]).toMatchObject({ parentId: 'P-1', epicId: undefined });
  });

  it('2: 中継がなく画面の HTML が返ったら、ログインできたことにしない', async () => {
    const { vi } = await import('vitest');
    vi.stubGlobal('fetch', async () => new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } }));
    await expect(new JiraApiService(creds).verifyAuth()).rejects.toThrow(/中継/);
  });
});
