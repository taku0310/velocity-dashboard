import type { Issue, Sprint, WorkLog } from '../types';
import { completionLimit, isCompletedSprint, recomputeSprint } from './sprintCalculations';

// スプリントは、どこでも開始日の古い順に並べる。
export function sortSprints(sprints: Sprint[]): Sprint[] {
  return [...sprints].sort(
    (a, b) => new Date(a.startDate).getTime() - new Date(b.startDate).getTime(),
  );
}

// 最初に開くスプリント: 進行中 → 最後に始まったもの → 最初に始まるもの（sprints は古い順）
export function defaultSprintId(sprints: Sprint[], now = new Date()): string | undefined {
  const started = sprints.filter((s) => new Date(s.startDate).getTime() <= now.getTime());
  const ongoing = started.filter((s) => !isCompletedSprint(s, now));
  return (ongoing[ongoing.length - 1] ?? started[started.length - 1] ?? sprints[0])?.id;
}

// 持ち越した課題は、複数のスプリントに同じ ID で入っている。最後のスプリントのものだけを残す。
export function uniqueIssues(sprints: Sprint[]): Issue[] {
  const byId = new Map<string, Issue>();
  for (const s of sprints) for (const i of s.issues) byId.set(i.id, i);
  return [...byId.values()];
}

// 状態と完了日をそろえる。終わったスプリントの課題は、そのスプリントの中で完了したことにする。
export function withCompletionDate(issue: Issue, lastSprint: Sprint, now = new Date()): Issue {
  if (issue.status !== 'Done') return { ...issue, completionDate: undefined };
  if (issue.completionDate) return issue;
  const at = Math.min(now.getTime(), completionLimit(lastSprint));
  return { ...issue, completionDate: new Date(at).toISOString() };
}

// 課題を ID で更新する。同じ課題はどのスプリントでも更新し、ID を変えたら親とエピックの参照も直す。
export function updateIssues(
  sprints: Sprint[],
  updates: Map<string, Partial<Issue>>,
  now = new Date(),
): Sprint[] {
  const lastSprint = new Map<string, Sprint>();
  for (const s of sprints) for (const i of s.issues) lastSprint.set(i.id, s);

  const renamed = new Map<string, string>();
  for (const [id, u] of updates) if (u.id && u.id !== id) renamed.set(id, u.id);
  const follow = (id?: string) => (id === undefined ? undefined : renamed.get(id) ?? id);

  return sprints.map((s) =>
    recomputeSprint({
      ...s,
      issues: s.issues.map((i) => {
        const u = updates.get(i.id);
        const next = u ? withCompletionDate({ ...i, ...u }, lastSprint.get(i.id)!, now) : i;
        return { ...next, parentId: follow(next.parentId), epicId: follow(next.epicId) };
      }),
    }),
  );
}

// 課題の属するエピック。自分に無ければ、親課題をたどって探す。
export function epicIdOf(issue: Issue, byId: Map<string, Issue>): string | undefined {
  const seen = new Set<string>();
  for (let i: Issue | undefined = issue; i && !seen.has(i.id); ) {
    seen.add(i.id);
    if (i.epicId && byId.get(i.epicId)?.type === 'Epic') return i.epicId;
    i = i.parentId ? byId.get(i.parentId) : undefined;
    if (i?.type === 'Epic') return i.id;
  }
  return undefined;
}

export interface EpicGroup {
  epic: Issue | null; // null はエピック未割り当て
  issues: Issue[];
}

// issues をエピックごとに分ける。エピックは別のスプリントにあることが多いので、allIssues から探す。
export function groupByEpic(issues: Issue[], allIssues: Issue[]): EpicGroup[] {
  const byId = new Map([...allIssues, ...issues].map((i) => [i.id, i]));
  const shown = new Set(issues.map((i) => i.id));
  const members = new Map<string | undefined, Issue[]>();
  for (const i of issues) {
    if (i.type === 'Epic') continue;
    const key = epicIdOf(i, byId);
    members.set(key, [...(members.get(key) ?? []), i]);
  }
  const groups: EpicGroup[] = [...byId.values()]
    .filter((i) => i.type === 'Epic' && (members.has(i.id) || shown.has(i.id)))
    .map((epic) => ({ epic, issues: members.get(epic.id) ?? [] }));
  const rest = members.get(undefined) ?? [];
  if (rest.length > 0 || groups.length === 0) groups.push({ epic: null, issues: rest });
  return groups;
}

// ---- 外から来たデータ（取り込んだファイル、保存した編集）の検査 ----

type Raw = Record<string, unknown>;

const STATUSES = ['To Do', 'In Progress', 'Review', 'Done'] as const;
const TYPES = ['Epic', 'Feature', 'Bug', 'Improvement', 'Task'] as const;
const PRIORITIES = ['Low', 'Medium', 'High', 'Critical'] as const;

function reader(raw: unknown, where: string) {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error(`${where}の形が正しくありません`);
  }
  const obj = raw as Raw;
  const bad = (key: string, want: string) => new Error(`${where}の ${key} は${want}にしてください`);
  const missing = (key: string) => obj[key] === undefined || obj[key] === null;
  const optional = <T>(key: string, read: () => T): T | undefined =>
    missing(key) ? undefined : read();

  const text = (key: string): string => {
    const v = obj[key];
    if (typeof v !== 'string') throw bad(key, '文字列');
    return v;
  };
  const number = (key: string): number => {
    const v = obj[key];
    if (typeof v !== 'number' || !Number.isFinite(v)) throw bad(key, '数値');
    return v;
  };
  const date = (key: string): string => {
    const v = obj[key];
    if (typeof v !== 'string' || Number.isNaN(new Date(v).getTime())) throw bad(key, '日付');
    return v;
  };
  return {
    id: (): string => {
      const v = obj.id;
      if (typeof v === 'number') return String(v);
      if (typeof v !== 'string' || !v.trim()) throw bad('id', '空でない文字列');
      return v;
    },
    text,
    date,
    number,
    textOr: (key: string, fallback: string) => optional(key, () => text(key)) ?? fallback,
    numberOr: (key: string, fallback: number) => optional(key, () => number(key)) ?? fallback,
    optionalText: (key: string) => optional(key, () => text(key)),
    optionalDate: (key: string) => optional(key, () => date(key)),
    optionalNumber: (key: string) => optional(key, () => number(key)),
    oneOf: <T extends string>(key: string, allowed: readonly T[], fallback: T): T =>
      optional(key, () => {
        const v = obj[key] as T;
        if (!allowed.includes(v)) throw bad(key, `${allowed.join('、')} のどれか`);
        return v;
      }) ?? fallback,
    list: <T>(key: string, read: (item: unknown, index: number) => T): T[] =>
      optional(key, () => {
        const v = obj[key];
        if (!Array.isArray(v)) throw bad(key, '配列');
        return v.map(read);
      }) ?? [],
    flag: (key: string) => obj[key] === true || undefined,
  };
}

function parseWorkLog(raw: unknown, where: string, index: number): WorkLog {
  const r = reader(raw, `${where}の worklogs の${index + 1}番目`);
  return {
    id: r.textOr('id', `wl-${index}`),
    author: r.textOr('author', ''),
    date: r.date('date'),
    timeSpentHours: r.numberOr('timeSpentHours', 0),
    comment: r.optionalText('comment'),
  };
}

function parseIssue(raw: unknown, where: string): Issue {
  const r = reader(raw, where);
  const id = r.id();
  const here = `${where}（${id}）`;
  const f = reader(raw, here);
  return {
    id,
    title: f.textOr('title', ''),
    points: f.numberOr('points', 0),
    status: f.oneOf('status', STATUSES, 'To Do'),
    assignee: f.textOr('assignee', ''),
    estimatedHours: f.numberOr('estimatedHours', 0),
    actualHours: f.numberOr('actualHours', 0),
    labels: f.list('labels', (l) => {
      if (typeof l !== 'string') throw new Error(`${here}の labels は文字列の配列にしてください`);
      return l;
    }),
    type: f.oneOf('type', TYPES, 'Task'),
    priority: f.oneOf('priority', PRIORITIES, 'Medium'),
    completionDate: f.optionalDate('completionDate'),
    startDate: f.optionalDate('startDate'),
    dueDate: f.optionalDate('dueDate'),
    epicId: f.optionalText('epicId'),
    parentId: f.optionalText('parentId'),
    order: f.optionalNumber('order'),
    worklogs: f.list('worklogs', (w, i) => parseWorkLog(w, here, i)),
  };
}

function rejectDuplicates(ids: string[], where: string): void {
  const twice = ids.find((id, i) => ids.indexOf(id) !== i);
  if (twice !== undefined) throw new Error(`${where}に同じ id が2つあります: ${twice}`);
}

// 欠けた項目は補い、合わない項目は場所を示した Error にする。
export function parseDataset(data: unknown): Sprint[] {
  if (!Array.isArray(data)) throw new Error('JSON はスプリントの配列にしてください');
  const sprints = data.map((raw, n): Sprint => {
    const where = `${n + 1}番目のスプリント`;
    const r = reader(raw, where);
    const id = r.id();
    const issues = r.list('issues', (i, m) => parseIssue(i, `${where}の${m + 1}番目の課題`));
    rejectDuplicates(issues.map((i) => i.id), where);
    return recomputeSprint({
      id,
      name: r.textOr('name', `Sprint ${id}`),
      startDate: r.date('startDate'),
      endDate: r.date('endDate'),
      closedAt: r.optionalDate('closedAt'),
      active: r.flag('active'),
      plannedPoints: 0,
      completedPoints: 0,
      plannedHours: 0,
      actualHours: 0,
      issues,
      burndown: [],
    });
  });
  rejectDuplicates(sprints.map((s) => s.id), 'スプリント');
  return sortSprints(sprints);
}
