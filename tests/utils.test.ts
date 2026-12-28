import { describe, expect, it } from 'vitest';
import { toCsv } from '../src/utils/csv';
import { dayStart, dayEnd, toInputDate, fromInputDate } from '../src/utils/dates';
import { defaultSprintId, parseDataset, sortSprints, uniqueIssues, updateIssues } from '../src/utils/dataset';
import { buildHierarchy, canSetParent, reorderSiblings } from '../src/utils/hierarchy';
import { buildAssigneePerformance, calculateKPI } from '../src/utils/dataCalculations';
import { recomputeSprint } from '../src/utils/sprintCalculations';
import { issue, sprint } from './builders';

const s1 = (issues = [issue('A')]) => sprint('1', '2026-01-01T00:00:00Z', '2026-01-14T00:00:00Z', issues);
const s2 = (issues = [issue('B')]) => sprint('2', '2026-01-15T00:00:00Z', '2026-01-28T00:00:00Z', issues);

describe('25: CSV', () => {
  it('数式になる文字で始まるセルを、文字として出す', () => {
    expect(toCsv([['=HYPERLINK("x")', '+1+1', '-2+3', '@SUM(1)', '\t=1', '＝1', '-5', '3.5', 'a=b']])).toBe(
      `"'=HYPERLINK(""x"")","'+1+1","'-2+3","'@SUM(1)","'\t=1","'＝1","-5","3.5","a=b"`,
    );
  });
});

describe('19: 日付（日本時間で動かす）', () => {
  it('その土地の日付で読み書きする', () => {
    expect(toInputDate('2026-12-30T23:00:00.000Z')).toBe('2026-12-31');
    expect(fromInputDate('2026-12-31', dayStart)).toBe('2026-12-30T15:00:00.000Z');
    expect(fromInputDate('2026-12-31', dayEnd)).toBe('2026-12-31T14:59:59.999Z');
  });
  it('日付を変えなければ、もとの時刻を残す', () => {
    expect(fromInputDate('2026-12-31', dayEnd, '2026-12-31T05:00:00.000Z')).toBe('2026-12-31T05:00:00.000Z');
    expect(fromInputDate('', dayEnd, '2026-12-31T05:00:00.000Z')).toBeUndefined();
  });
  it('最終日の夕方に終わった課題も数える', () => {
    const s = sprint('1', fromInputDate('2026-12-18', dayStart)!, fromInputDate('2026-12-31', dayEnd)!, [
      issue('A', { status: 'Done', completionDate: '2026-12-31T09:00:00.000Z', points: 3 }),
    ]);
    expect(s.completedPoints).toBe(3);
    expect(s.burndown).toHaveLength(15);
    expect(s.burndown.at(-1)!.remaining).toBe(0);
  });
});

describe('5, 12: 課題の更新', () => {
  it('ID を変えると、親とエピックの参照も変わる', () => {
    const before = [s1([issue('E', { type: 'Epic' })]), s2([issue('C', { epicId: 'E' }), issue('D', { parentId: 'E' })])];
    const after = updateIssues(before, new Map([['E', { id: 'E9' }]]));
    expect(after[1].issues.map((i) => [i.epicId, i.parentId])).toEqual([['E9', undefined], [undefined, 'E9']]);
  });
  it('持ち越した課題を Done にすると、最後のスプリントだけで数える', () => {
    const now = new Date('2026-01-20T00:00:00Z');
    const after = updateIssues([s1([issue('P')]), s2([issue('P')])], new Map([['P', { status: 'Done' as const }]]), now);
    expect(after.map((s) => s.issues[0].status)).toEqual(['Done', 'Done']);
    expect(after.map((s) => s.completedPoints)).toEqual([0, 1]);
  });
  it('終わったスプリントの課題を Done にしても、そのスプリントで数える', () => {
    const after = updateIssues([s1()], new Map([['A', { status: 'Done' as const }]]), new Date('2026-06-01T00:00:00Z'));
    expect(after[0].completedPoints).toBe(1);
  });
  it('一覧では、持ち越した課題を最後のスプリントの1件にする', () => {
    const list = uniqueIssues([s1([issue('P', { title: 'old' })]), s2([issue('P', { title: 'new' })])]);
    expect(list.map((i) => i.title)).toEqual(['new']);
  });
});

describe('11: 集計', () => {
  it('始まる前に終わっていた課題は数えない', () => {
    const s = s2([issue('P', { status: 'Done', completionDate: '2026-01-03T00:00:00Z' })]);
    expect(s.completedPoints).toBe(0);
    expect(calculateKPI(s).completedIssues).toBe(0);
    expect(buildAssigneePerformance(s)[0].completedIssues).toBe(0);
  });
  it('17: エピックは課題の件数に入れない', () => {
    const s = s1([issue('E', { type: 'Epic' }), issue('A', { assignee: 'x' })]);
    expect(calculateKPI(s).totalIssues).toBe(1);
    expect(buildAssigneePerformance(s).map((a) => a.assignee)).toEqual(['x']);
  });
  it('期限を過ぎても閉じていないスプリントは、続いているものとして数える', () => {
    const s = recomputeSprint({ ...s1([issue('A', { status: 'Done', completionDate: '2026-01-20T00:00:00Z' })]), active: true });
    expect(s.completedPoints).toBe(1);
  });
});

describe('20: スプリントの順番', () => {
  it('開始日の古い順に並べる', () => {
    expect(sortSprints([s2(), s1()]).map((s) => s.id)).toEqual(['1', '2']);
  });
  it('進行中のもの、なければ最後に始まったものを選ぶ', () => {
    const future = sprint('3', '2027-01-01T00:00:00Z', '2027-01-14T00:00:00Z');
    expect(defaultSprintId([s1(), s2(), future], new Date('2026-01-10T00:00:00Z'))).toBe('1');
    expect(defaultSprintId([s1(), s2(), future], new Date('2026-06-01T00:00:00Z'))).toBe('2');
    expect(defaultSprintId([future], new Date('2026-06-01T00:00:00Z'))).toBe('3');
    expect(defaultSprintId([])).toBeUndefined();
  });
});

describe('5, 13, 14: 階層', () => {
  it('壊れた親子関係でも、全部の課題を1回ずつ出す', () => {
    const rows = buildHierarchy([issue('P', { parentId: 'P' }), issue('A', { parentId: 'B' }), issue('B', { parentId: 'A' }), issue('P')]);
    expect(rows.map((r) => r.issue.id).sort()).toEqual(['A', 'B', 'P']);
  });
  it('間の課題を隠さない一覧なら、輪になる親子を断る', () => {
    const all = [issue('A'), issue('B', { parentId: 'A' }), issue('C', { parentId: 'B' })];
    expect(canSetParent(all, 'A', 'C')).toBe(false);
  });
  it('並び順がなくても、落とした場所に入る', () => {
    const apply = (list: ReturnType<typeof issue>[], moved: string, ref: string, pos: 'above' | 'below') => {
      const orders = reorderSiblings(list, moved, ref, pos);
      return buildHierarchy(list.map((i) => ({ ...i, order: orders.get(i.id) ?? i.order }))).map((r) => r.issue.id);
    };
    const none = [issue('T-1'), issue('T-2'), issue('T-3')];
    expect(apply(none, 'T-1', 'T-2', 'below')).toEqual(['T-2', 'T-1', 'T-3']);
    expect(apply(none, 'T-3', 'T-1', 'below')).toEqual(['T-1', 'T-3', 'T-2']);
    const same = [issue('X', { order: 2 }), issue('Y', { order: 2 }), issue('Z', { order: 3 })];
    expect(apply(same, 'Z', 'Y', 'above')).toEqual(['X', 'Z', 'Y']);
  });
});

describe('22: データの検査', () => {
  const base = { id: 1, name: 'S', startDate: '2026-01-01', endDate: '2026-01-14' };
  it('ない項目を補う', () => {
    const [s] = parseDataset([{ ...base, issues: [{ id: 'A' }] }, { ...base, id: 2 }]);
    expect(s.id).toBe('1');
    expect(s.issues[0]).toMatchObject({ title: '', labels: [], assignee: '', points: 0, status: 'To Do', type: 'Task' });
  });
  it.each([
    [{}, /配列/],
    [[null], /1番目のスプリント/],
    [[{ ...base, startDate: 'x' }], /startDate/],
    [[base, base], /id/],
    [[{ ...base, issues: {} }], /issues/],
    [[{ ...base, issues: [{ title: 'x' }] }], /id/],
    [[{ ...base, issues: [{ id: 'A' }, { id: 'A' }] }], /A/],
    [[{ ...base, issues: [{ id: 'A', status: '完了' }] }], /status/],
    [[{ ...base, issues: [{ id: 'A', points: '3' }] }], /points/],
    [[{ ...base, issues: [{ id: 'A', worklogs: [{}] }] }], /worklogs/],
  ])('合わないデータを、場所を示して断る: %j', (data, message) => {
    expect(() => parseDataset(data)).toThrow(message);
  });
});
