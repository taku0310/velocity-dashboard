import type { Issue, IssuePriority, IssueStatus, IssueType, JiraCredentials, Sprint } from '../types';
import { sortSprints } from '../utils/dataset';
import { recomputeSprint } from '../utils/sprintCalculations';
import { CACHE_PREFIX, scopeOf } from '../utils/storage';

const SPRINT_COUNT = 6;
const CACHE_TTL = 5 * 60 * 1000;
const POINT_FIELD_NAMES = ['Story Points', 'Story point estimate', 'ストーリーポイント', 'ストーリー ポイント'];

interface RawSprint {
  id: number;
  name: string;
  startDate?: string;
  endDate?: string;
  completeDate?: string;
  state?: string;
}

interface RawStatus {
  name: string;
  statusCategory?: { key: string };
}

interface RawIssueType {
  name: string;
  hierarchyLevel?: number;
}

interface RawParent {
  key: string;
  fields?: { summary?: string; status?: RawStatus; issuetype?: RawIssueType };
}

interface RawIssue {
  key: string;
  fields: {
    summary: string;
    status: RawStatus;
    assignee?: { displayName: string } | null;
    timetracking?: { originalEstimateSeconds?: number; timeSpentSeconds?: number };
    labels?: string[];
    issuetype: RawIssueType;
    priority?: { name: string } | null;
    resolutiondate?: string | null;
    statuscategorychangedate?: string | null;
    parent?: RawParent;
    [customField: string]: unknown;
  };
}

export interface SprintsResult {
  sprints: Sprint[];
  warning: string | null;
}

const hours = (seconds = 0) => Math.round(seconds / 360) / 10;

const isEpic = (t?: RawIssueType) =>
  t?.hierarchyLevel === 1 || /^(epic|エピック)$/i.test(t?.name ?? '');

function normalizeStatus(s?: RawStatus): IssueStatus {
  // 状態の名前は自由に付けられるので、Jira の分類（new / indeterminate / done）で決める。
  if (s?.statusCategory?.key === 'done') return 'Done';
  if (s?.statusCategory?.key !== 'indeterminate') return 'To Do';
  return /review|レビュー/i.test(s.name) ? 'Review' : 'In Progress';
}

function normalizeType(t: RawIssueType): IssueType {
  if (isEpic(t)) return 'Epic';
  if (/bug|バグ|不具合/i.test(t.name)) return 'Bug';
  if (/improvement|改善/i.test(t.name)) return 'Improvement';
  if (/story|feature|ストーリー|機能/i.test(t.name)) return 'Feature';
  return 'Task';
}

function normalizePriority(name = ''): IssuePriority {
  if (/critical|highest|最高/i.test(name)) return 'Critical';
  if (/high|高/i.test(name)) return 'High';
  if (/low|低/i.test(name)) return 'Low';
  return 'Medium';
}

export class JiraApiService {
  private cachePrefix: string;

  constructor(private credentials: JiraCredentials) {
    this.cachePrefix = `${CACHE_PREFIX}:${scopeOf(credentials)}:`;
  }

  // 中継（server/jiraProxy.ts）を通して読む。
  private async get<T>(path: string): Promise<T> {
    const { instanceUrl, email, token } = this.credentials;
    const query = new URLSearchParams({ instance: instanceUrl.trim(), path });
    const basic = btoa(String.fromCharCode(...new TextEncoder().encode(`${email}:${token}`)));
    const response = await fetch(`/api/jira?${query}`, {
      headers: { Authorization: `Basic ${basic}`, Accept: 'application/json' },
    });
    const isJson = response.headers.get('content-type')?.includes('json');
    if (!response.ok) {
      const body = isJson ? await response.json().catch(() => null) : null;
      const message =
        response.status === 401 ? 'Email と API Token を確認してください' : body?.message;
      const reason = message ? `: ${message}` : '';
      throw new Error(`Jira からの取得に失敗しました（${response.status}）${reason}`);
    }
    if (!isJson) {
      throw new Error('Jira への中継 /api/jira がありません。npm run dev か npm run preview で動かしてください');
    }
    return response.json();
  }

  async verifyAuth(): Promise<void> {
    await this.get('/rest/api/3/myself');
  }

  async fetchSprintsWithIssues({ fresh = false } = {}): Promise<SprintsResult> {
    const cached = fresh ? null : this.readCache();
    if (cached) return cached;

    const raws = await this.fetchSprints();
    const pointsField = await this.findPointsField();
    const parents = new Map<string, RawParent>();
    const sprints = await Promise.all(
      raws.map(async (raw) => {
        const issues = await this.fetchIssues(raw.id, pointsField);
        for (const { fields } of issues) {
          if (fields.parent) parents.set(fields.parent.key, fields.parent);
        }
        return this.toSprint(raw, issues, pointsField);
      }),
    );

    const result: SprintsResult = {
      sprints: this.addMissingEpics(sortSprints(sprints), parents),
      warning: pointsField
        ? null
        : 'ストーリーポイントの項目が見つからないため、ポイントを 0 と表示しています',
    };
    this.writeCache(result);
    return result;
  }

  private async fetchSprints(): Promise<RawSprint[]> {
    const board = encodeURIComponent(this.credentials.boardId.trim());
    const all: RawSprint[] = [];
    for (;;) {
      const page = await this.get<{ values?: RawSprint[]; isLast?: boolean }>(
        `/rest/agile/1.0/board/${board}/sprint?state=active,closed&startAt=${all.length}`,
      );
      const values = page.values ?? [];
      all.push(...values);
      if (page.isLast !== false || values.length === 0) break;
    }
    const start = (s: RawSprint) => (s.startDate ? new Date(s.startDate).getTime() : 0);
    return all.sort((a, b) => start(a) - start(b)).slice(-SPRINT_COUNT);
  }

  // ポイントの項目は Jira ごとに違う。ボードの見積もりの設定、なければ項目名で探す。
  private async findPointsField(): Promise<string | null> {
    const board = encodeURIComponent(this.credentials.boardId.trim());
    try {
      const config = await this.get<{ estimation?: { field?: { fieldId?: string } } }>(
        `/rest/agile/1.0/board/${board}/configuration`,
      );
      const id = config.estimation?.field?.fieldId;
      if (id?.startsWith('customfield_')) return id;
    } catch {
      // 設定を読む権限がないことがある
    }
    try {
      const fields = await this.get<Array<{ id: string; name: string }>>('/rest/api/3/field');
      const names = POINT_FIELD_NAMES.map((n) => n.toLowerCase());
      return fields.find((f) => names.includes(f.name.toLowerCase()))?.id ?? null;
    } catch {
      return null;
    }
  }

  private async fetchIssues(sprintId: number, pointsField: string | null): Promise<RawIssue[]> {
    const fields = [
      'summary', 'status', 'assignee', 'timetracking', 'labels', 'issuetype', 'priority',
      'resolutiondate', 'statuscategorychangedate', 'parent', ...(pointsField ? [pointsField] : []),
    ];
    const issues: RawIssue[] = [];
    let nextPageToken: string | undefined;
    do {
      const query = new URLSearchParams({
        jql: `sprint = ${sprintId} ORDER BY key`,
        maxResults: '100',
        fields: fields.join(','),
        ...(nextPageToken ? { nextPageToken } : {}),
      });
      const page = await this.get<{ issues?: RawIssue[]; nextPageToken?: string }>(
        `/rest/api/3/search/jql?${query}`,
      );
      issues.push(...(page.issues ?? []));
      nextPageToken = page.nextPageToken;
    } while (nextPageToken);
    return issues;
  }

  private toSprint(raw: RawSprint, issues: RawIssue[], pointsField: string | null): Sprint {
    const now = new Date().toISOString();
    return recomputeSprint({
      id: String(raw.id),
      name: raw.name,
      startDate: raw.startDate ?? now,
      endDate: raw.endDate ?? raw.completeDate ?? now,
      closedAt: raw.completeDate,
      active: raw.state === 'active' || undefined,
      plannedPoints: 0,
      completedPoints: 0,
      plannedHours: 0,
      actualHours: 0,
      issues: issues.map((i) => this.toIssue(i, pointsField)),
      burndown: [],
    });
  }

  private toIssue({ key, fields }: RawIssue, pointsField: string | null): Issue {
    const status = normalizeStatus(fields.status);
    const points = pointsField ? fields[pointsField] : null;
    const underEpic = isEpic(fields.parent?.fields?.issuetype);
    return {
      id: key,
      title: fields.summary,
      status,
      points: typeof points === 'number' ? points : 0,
      assignee: fields.assignee?.displayName ?? '',
      estimatedHours: hours(fields.timetracking?.originalEstimateSeconds),
      actualHours: hours(fields.timetracking?.timeSpentSeconds),
      labels: fields.labels ?? [],
      type: normalizeType(fields.issuetype),
      priority: normalizePriority(fields.priority?.name),
      completionDate:
        status === 'Done'
          ? fields.resolutiondate ?? fields.statuscategorychangedate ?? undefined
          : undefined,
      epicId: underEpic ? fields.parent?.key : undefined,
      parentId: underEpic ? undefined : fields.parent?.key,
    };
  }

  // エピックはふつうスプリントに入らないので、課題の parent から作り、最初のスプリントに置く。
  private addMissingEpics(sprints: Sprint[], parents: Map<string, RawParent>): Sprint[] {
    const known = new Set(sprints.flatMap((s) => s.issues.map((i) => i.id)));
    const epics = [...parents.values()]
      .filter((p) => isEpic(p.fields?.issuetype) && !known.has(p.key))
      .map((p): Issue => ({
        id: p.key,
        title: p.fields?.summary ?? p.key,
        status: normalizeStatus(p.fields?.status),
        points: 0,
        assignee: '',
        estimatedHours: 0,
        actualHours: 0,
        labels: [],
        type: 'Epic',
        priority: 'Medium',
      }));
    if (epics.length === 0) return sprints;
    return sprints.map((s, i) => (i === 0 ? { ...s, issues: [...s.issues, ...epics] } : s));
  }

  private readCache(): SprintsResult | null {
    try {
      const { data, timestamp } = JSON.parse(localStorage.getItem(`${this.cachePrefix}sprints`)!);
      return Date.now() - timestamp <= CACHE_TTL ? data : null;
    } catch {
      return null;
    }
  }

  private writeCache(data: SprintsResult): void {
    try {
      localStorage.setItem(
        `${this.cachePrefix}sprints`,
        JSON.stringify({ data, timestamp: Date.now() }),
      );
    } catch {
      // localStorage が満杯の場合はスキップ
    }
  }
}
