import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Download,
  EyeOff,
  FileText,
  Kanban,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Plus,
  RefreshCw,
  RotateCcw,
  Upload,
} from 'lucide-react';
import type { Issue, IssueStatus, Sprint } from '../types';
import { TabBar, type TabItem } from './TabBar';
import { KPICards } from './KPICards';
import { BurndownChart } from './BurndownChart';
import { VelocityChart } from './VelocityChart';
import { EstimateAccuracyChart } from './EstimateAccuracyChart';
import { AssigneeTable } from './AssigneeTable';
import { IssuesTable } from './IssuesTable';
import { WorkLogList } from './WorkLogList';
import { ProgressBoard } from './ProgressBoard';
import { GanttChart } from './GanttChart';
import { IssueEditModal } from './IssueEditModal';
import { SprintEditModal } from './SprintEditModal';
import { FiltersBar, type IssueFilters } from './FiltersBar';
import {
  buildAssigneePerformance,
  buildEstimateAccuracy,
  buildSprintSummary,
  buildVelocityData,
  calculateKPI,
} from '../utils/dataCalculations';
import { toCsv } from '../utils/csv';
import { defaultSprintId, parseDataset, uniqueIssues } from '../utils/dataset';
import { toInputDate } from '../utils/dates';
import { getSiblings, reorderSiblings } from '../utils/hierarchy';
import { downloadMarkdown, generateMarkdownReport } from '../utils/markdownExport';
import {
  createEmptyIssue,
  createEmptySprint,
  isCompletedSprint,
  recomputeSprint,
} from '../utils/sprintCalculations';

type TabId = 'summary' | 'progress' | 'gantt' | 'issues' | 'reports';

const TABS: TabItem[] = [
  { id: 'summary', label: 'サマリ', icon: LayoutDashboard },
  { id: 'progress', label: '進捗', icon: Kanban },
  { id: 'gantt', label: 'ガント', icon: CalendarDays },
  { id: 'issues', label: '課題管理', icon: ListChecks },
  { id: 'reports', label: 'レポート', icon: FileText },
];

interface Props {
  sprints: Sprint[];
  hasLocalEdits: boolean;
  onAddIssue: (sprintId: string, issue: Issue) => void;
  onEditIssues: (updates: Map<string, Partial<Issue>>) => void;
  onDeleteIssue: (sprintId: string | null, issueId: string) => void;
  onSaveSprint: (sprint: Sprint) => void;
  onDeleteSprint: (sprintId: string) => void;
  onResetToSource: () => void;
  onImportDataset: (sprints: Sprint[]) => void;
  onLogout: () => void;
  onRefresh: () => void;
  warning?: string | null;
}

function downloadJson(data: unknown, filename: string) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function downloadCsv(rows: string[][], filename: string) {
  const csv = toCsv(rows);
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// 開いている課題。sprintId は開いた場所のスプリントで、全スプリントの一覧から開いたときは null
interface EditingIssue {
  issue: Issue;
  isNew: boolean;
  sprintId: string | null;
}

export function Dashboard(props: Props) {
  const {
    sprints,
    hasLocalEdits,
    onAddIssue,
    onEditIssues,
    onDeleteIssue,
    onSaveSprint,
    onDeleteSprint,
    onResetToSource,
    onImportDataset,
    onLogout,
    onRefresh,
    warning,
  } = props;

  const [selectedSprintId, setSelectedSprintId] = useState(() => defaultSprintId(sprints));
  const [activeTab, setActiveTab] = useState<TabId>(() => {
    const stored = localStorage.getItem('activeTab') as TabId | null;
    return stored && TABS.some((t) => t.id === stored) ? stored : 'summary';
  });
  const [editingIssue, setEditingIssue] = useState<EditingIssue | null>(null);
  const [editingSprint, setEditingSprint] = useState<{ sprint: Sprint; isNew: boolean } | null>(
    null,
  );
  const [hideCompletedSprints, setHideCompletedSprints] = useState(false);
  const [issuesShowAllSprints, setIssuesShowAllSprints] = useState(false);
  const [filters, setFilters] = useState<IssueFilters>({
    search: '',
    status: 'all',
    assignee: '',
    label: '',
  });

  useEffect(() => {
    localStorage.setItem('activeTab', activeTab);
  }, [activeTab]);

  useEffect(() => {
    if (!sprints.find((s) => s.id === selectedSprintId)) {
      setSelectedSprintId(defaultSprintId(sprints));
    }
  }, [sprints, selectedSprintId]);

  const selectedSprint = useMemo(
    () => sprints.find((s) => s.id === selectedSprintId) || sprints[0],
    [sprints, selectedSprintId],
  );

  const visibleSprintsForTabs = useMemo(
    () => (hideCompletedSprints ? sprints.filter((s) => !isCompletedSprint(s)) : sprints),
    [sprints, hideCompletedSprints],
  );

  // 課題に対するフィルタ適用
  const applyFilters = (list: Issue[]): Issue[] => {
    const lower = filters.search.toLowerCase();
    return list.filter((i) => {
      if (filters.status !== 'all' && i.status !== filters.status) return false;
      if (filters.assignee && i.assignee !== filters.assignee) return false;
      if (filters.label && !i.labels.includes(filters.label)) return false;
      if (lower) {
        const match =
          i.id.toLowerCase().includes(lower) ||
          i.title.toLowerCase().includes(lower) ||
          i.assignee.toLowerCase().includes(lower);
        if (!match) return false;
      }
      return true;
    });
  };

  const filteredIssues = useMemo(
    () => (selectedSprint ? applyFilters(selectedSprint.issues) : []),
    [selectedSprint, filters],
  );

  // 全スプリントの課題（Gantt と「全スプリント表示」用）
  const allIssuesAllSprints = useMemo(() => uniqueIssues(sprints), [sprints]);

  const filteredAllIssues = useMemo(
    () => applyFilters(allIssuesAllSprints),
    [allIssuesAllSprints, filters],
  );

  const filteredSprintView: Sprint | null = useMemo(() => {
    if (!selectedSprint) return null;
    // 件数だけでなく、ポイントや時間も絞り込んだ課題で計算する
    return recomputeSprint({ ...selectedSprint, issues: filteredIssues });
  }, [selectedSprint, filteredIssues]);

  const metrics = useMemo(
    () => (filteredSprintView ? calculateKPI(filteredSprintView) : null),
    [filteredSprintView],
  );
  const velocityData = useMemo(() => buildVelocityData(sprints), [sprints]);
  const accuracyData = useMemo(
    () => (filteredSprintView ? buildEstimateAccuracy(filteredSprintView) : []),
    [filteredSprintView],
  );
  const assigneeData = useMemo(
    () => (filteredSprintView ? buildAssigneePerformance(filteredSprintView) : []),
    [filteredSprintView],
  );
  const summary = useMemo(
    () => (filteredSprintView && metrics ? buildSprintSummary(filteredSprintView, metrics) : ''),
    [filteredSprintView, metrics],
  );

  const allAssignees = useMemo(() => {
    const set = new Set<string>();
    sprints.forEach((s) => s.issues.forEach((i) => set.add(i.assignee)));
    return Array.from(set).filter(Boolean).sort();
  }, [sprints]);

  const allLabels = useMemo(() => {
    const set = new Set<string>();
    sprints.forEach((s) => s.issues.forEach((i) => i.labels.forEach((l) => set.add(l))));
    return Array.from(set).sort();
  }, [sprints]);

  const editIssue = (issueId: string, updates: Partial<Issue>) =>
    onEditIssues(new Map([[issueId, updates]]));

  // ガント用: 並べ替え。兄弟全員の order を振り直す
  const handleGanttReorder = (
    movedId: string,
    refId: string,
    position: 'above' | 'below',
  ) => {
    const siblings = getSiblings(allIssuesAllSprints, refId);
    const orders = reorderSiblings(siblings, movedId, refId, position);
    onEditIssues(new Map([...orders].map(([id, order]) => [id, { order }])));
  };

  const handleExportMarkdown = () => {
    if (!filteredSprintView || !metrics) return;
    const md = generateMarkdownReport(filteredSprintView, metrics, assigneeData);
    downloadMarkdown(md, `${selectedSprint.name}-retrospective.md`);
  };

  const handleExportJson = () => {
    downloadJson(sprints, `dataset-${toInputDate(new Date().toISOString())}.json`);
  };

  const handleExportCsv = () => {
    if (!selectedSprint) return;
    const header = [
      'ID',
      'Title',
      'Status',
      'Assignee',
      'Points',
      'EstimatedHours',
      'ActualHours',
      'Type',
      'Priority',
      'StartDate',
      'DueDate',
      'CompletionDate',
      'EpicID',
      'ParentID',
      'Labels',
    ];
    const source = issuesShowAllSprints ? filteredAllIssues : filteredIssues;
    const rows = source.map((i) => [
      i.id,
      i.title,
      i.status,
      i.assignee,
      String(i.points),
      String(i.estimatedHours),
      String(i.actualHours),
      i.type,
      i.priority,
      i.startDate || '',
      i.dueDate || '',
      i.completionDate || '',
      i.epicId || '',
      i.parentId || '',
      i.labels.join('|'),
    ]);
    downloadCsv([header, ...rows], `${selectedSprint.name}-issues.csv`);
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      onImportDataset(parseDataset(data));
    } catch (err) {
      const msg = err instanceof Error ? err.message : '読み込みに失敗しました';
      alert(`インポート失敗: ${msg}`);
    }
    e.target.value = '';
  };

  // 追加する課題とスプリントは、保存するまで下書きのまま持つ
  const openNewIssue = (status?: IssueStatus, epicId?: string) => {
    if (!selectedSprint) return;
    const issue = createEmptyIssue(selectedSprint.startDate, selectedSprint.endDate);
    setEditingIssue({
      issue: { ...issue, status: status ?? issue.status, epicId },
      isNew: true,
      sprintId: selectedSprint.id,
    });
  };

  const handleAddSprint = () =>
    setEditingSprint({ sprint: createEmptySprint(`Sprint ${sprints.length + 1}`), isNew: true });

  const issuesForCurrentTab = issuesShowAllSprints ? filteredAllIssues : filteredIssues;

  const openIssue = (issue: Issue) =>
    setEditingIssue({ issue, isNew: false, sprintId: selectedSprint?.id ?? null });
  const openIssueFromAll = (issue: Issue) =>
    setEditingIssue({ issue, isNew: false, sprintId: null });

  const renderTab = () => {
    if (!selectedSprint || !metrics || !filteredSprintView) {
      return (
        <p className="text-slate-300 text-center py-16">
          スプリントがありません。「新規スプリント」で追加するか、JSON をインポートしてください。
        </p>
      );
    }
    switch (activeTab) {
      case 'summary':
        return (
          <div className="space-y-6">
            <KPICards metrics={metrics} />
            <div className="bg-slate-800 bg-opacity-50 border border-slate-700 rounded-xl p-6 backdrop-blur">
              <h2 className="text-lg font-bold mb-2">スプリント結果サマリー</h2>
              <p className="text-slate-200 leading-relaxed">{summary}</p>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <BurndownChart data={filteredSprintView.burndown} />
              <VelocityChart data={velocityData} />
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <EstimateAccuracyChart data={accuracyData} />
              <AssigneeTable data={assigneeData} />
            </div>
          </div>
        );

      case 'progress':
        return (
          <div className="space-y-6">
            <KPICards metrics={metrics} />
            <ProgressBoard
              issues={filteredIssues}
              allIssues={allIssuesAllSprints}
              onIssueClick={openIssue}
              onAdd={(status, epicId) => openNewIssue(status, epicId)}
              onStatusChange={(issueId, newStatus) => editIssue(issueId, { status: newStatus })}
            />
            <BurndownChart data={filteredSprintView.burndown} />
          </div>
        );

      case 'gantt':
        return (
          <GanttChart
            sprints={sprints}
            issues={filteredAllIssues}
            allIssues={allIssuesAllSprints}
            onIssueClick={openIssueFromAll}
            onSetParent={(childId, newParentId) => {
              const parent = allIssuesAllSprints.find((i) => i.id === newParentId);
              if (!parent) {
                editIssue(childId, { parentId: undefined, epicId: undefined });
              } else if (parent.type === 'Epic') {
                editIssue(childId, { epicId: parent.id, parentId: undefined });
              } else {
                editIssue(childId, { parentId: parent.id });
              }
            }}
            onReorder={handleGanttReorder}
          />
        );

      case 'issues':
        return (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-sm text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={issuesShowAllSprints}
                  onChange={(e) => setIssuesShowAllSprints(e.target.checked)}
                  className="rounded"
                />
                全スプリントの課題を表示
              </label>
              <button
                onClick={() => openNewIssue()}
                className="px-3 py-2 bg-blue-600 hover:bg-blue-700 rounded-lg text-sm flex items-center gap-2"
              >
                <Plus size={16} />
                課題を追加（{selectedSprint.name}）
              </button>
            </div>
            <IssuesTable
              issues={issuesForCurrentTab}
              allIssues={allIssuesAllSprints}
              onIssueClick={issuesShowAllSprints ? openIssueFromAll : openIssue}
              groupByEpic
            />
            <WorkLogList issues={issuesForCurrentTab} />
          </div>
        );

      case 'reports':
        return (
          <div className="space-y-6">
            <div className="bg-slate-800 bg-opacity-50 border border-slate-700 rounded-xl p-6 backdrop-blur">
              <h2 className="text-xl font-bold mb-4">エクスポート</h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <button
                  onClick={handleExportMarkdown}
                  className="px-4 py-3 bg-emerald-700 hover:bg-emerald-600 rounded-lg text-sm flex items-center justify-center gap-2"
                >
                  <Download size={16} />
                  Markdown レポート
                </button>
                <button
                  onClick={handleExportCsv}
                  className="px-4 py-3 bg-emerald-700 hover:bg-emerald-600 rounded-lg text-sm flex items-center justify-center gap-2"
                >
                  <Download size={16} />
                  CSV（課題一覧）
                </button>
                <button
                  onClick={handleExportJson}
                  className="px-4 py-3 bg-emerald-700 hover:bg-emerald-600 rounded-lg text-sm flex items-center justify-center gap-2"
                >
                  <Download size={16} />
                  JSON（全スプリント）
                </button>
              </div>
            </div>
            <VelocityChart data={velocityData} />
            <AssigneeTable data={assigneeData} />
            <EstimateAccuracyChart data={accuracyData} />
            <div className="bg-slate-800 bg-opacity-50 border border-slate-700 rounded-xl p-6 backdrop-blur">
              <h2 className="text-lg font-bold mb-2">サマリー</h2>
              <p className="text-slate-200 leading-relaxed">{summary}</p>
            </div>
          </div>
        );
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 p-4 md:p-6 text-white">
      <div className="max-w-7xl mx-auto">
        <header className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
          <div>
            <h1 className="text-3xl font-bold bg-gradient-to-r from-blue-400 to-purple-400 bg-clip-text text-transparent">
              Velocity Dashboard
            </h1>
            <p className="text-slate-400 text-sm">Jira スプリント実績分析 & 進捗管理</p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              onClick={onRefresh}
              title="データを再取得"
              className="px-3 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg text-sm flex items-center gap-2"
            >
              <RefreshCw size={16} />
            </button>
            {hasLocalEdits && (
              <button
                onClick={onResetToSource}
                title="ローカル編集を破棄してソースに戻す"
                className="px-3 py-2 bg-amber-700 hover:bg-amber-600 rounded-lg text-sm flex items-center gap-2"
              >
                <RotateCcw size={16} />
                編集を破棄
              </button>
            )}
            <label className="px-3 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg text-sm flex items-center gap-2 cursor-pointer">
              <Upload size={16} />
              インポート
              <input
                type="file"
                accept="application/json"
                onChange={handleImportJson}
                className="hidden"
              />
            </label>
            <button
              onClick={onLogout}
              className="px-3 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg text-sm flex items-center gap-2"
            >
              <LogOut size={16} />
              ログアウト
            </button>
          </div>
        </header>

        {warning && (
          <div className="mb-4 flex items-start gap-2 bg-amber-900 bg-opacity-30 border border-amber-700 text-amber-100 px-4 py-3 rounded-lg text-sm">
            <AlertTriangle size={16} className="flex-shrink-0 mt-0.5" />
            <span>{warning}</span>
          </div>
        )}

        {hasLocalEdits && (
          <div className="mb-4 bg-blue-900/30 border border-blue-700 text-blue-100 px-4 py-2 rounded-lg text-xs">
            ローカル編集が保存されています（ブラウザに永続化）。再取得したデータは、編集を破棄すると表示されます。
          </div>
        )}

        <div className="flex gap-2 flex-wrap mb-2 items-center">
          {visibleSprintsForTabs.map((sprint) => {
            const completed = isCompletedSprint(sprint);
            return (
              <button
                key={sprint.id}
                onClick={() => setSelectedSprintId(sprint.id)}
                onDoubleClick={() => setEditingSprint({ sprint, isNew: false })}
                className={`px-3 py-2 rounded-lg text-sm font-medium transition-all flex items-center gap-1.5 ${
                  selectedSprintId === sprint.id
                    ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/20'
                    : completed
                      ? 'bg-slate-800/60 hover:bg-slate-700 text-slate-400 border border-slate-700'
                      : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700'
                }`}
                title={completed ? '完了スプリント（ダブルクリックで編集）' : 'ダブルクリックで編集'}
              >
                {completed && (
                  <CheckCircle2 size={12} className="text-emerald-400 flex-shrink-0" />
                )}
                {sprint.name}
              </button>
            );
          })}
          <button
            onClick={handleAddSprint}
            className="px-3 py-2 bg-slate-800 hover:bg-slate-700 border border-dashed border-slate-600 rounded-lg text-sm flex items-center gap-1 text-slate-300"
          >
            <Plus size={14} />
            新規スプリント
          </button>
        </div>
        <div className="mb-6">
          <label className="flex items-center gap-2 text-xs text-slate-400 cursor-pointer w-fit">
            <input
              type="checkbox"
              checked={hideCompletedSprints}
              onChange={(e) => setHideCompletedSprints(e.target.checked)}
              className="rounded"
            />
            <EyeOff size={12} />
            完了スプリントを隠す
          </label>
        </div>

        <TabBar tabs={TABS} activeId={activeTab} onChange={(id) => setActiveTab(id as TabId)} />

        <FiltersBar
          filters={filters}
          onChange={setFilters}
          assignees={allAssignees}
          labels={allLabels}
        />

        {renderTab()}

        <footer className="mt-10 text-center text-slate-500 text-xs">
          Velocity Dashboard · {new Date().getFullYear()}
        </footer>
      </div>

      {editingIssue && (
        <IssueEditModal
          issue={editingIssue.issue}
          isNew={editingIssue.isNew}
          assignees={allAssignees}
          allIssues={allIssuesAllSprints}
          onSave={(updated) => {
            const { issue, isNew, sprintId } = editingIssue;
            if (isNew && sprintId) onAddIssue(sprintId, updated);
            else editIssue(issue.id, updated);
            setEditingIssue(null);
          }}
          onDelete={() => {
            onDeleteIssue(editingIssue.sprintId, editingIssue.issue.id);
            setEditingIssue(null);
          }}
          onClose={() => setEditingIssue(null)}
        />
      )}

      {editingSprint && (
        <SprintEditModal
          sprint={editingSprint.sprint}
          isNew={editingSprint.isNew}
          onSave={(updates) => {
            const { sprint, isNew } = editingSprint;
            // 終了日を変えたら、Jira で閉じた日時でなく、その日付で集計する
            const closedAt = updates.endDate === sprint.endDate ? sprint.closedAt : undefined;
            onSaveSprint({ ...sprint, ...updates, closedAt });
            if (isNew) setSelectedSprintId(sprint.id);
            setEditingSprint(null);
          }}
          onDelete={() => {
            const { id, name, issues } = editingSprint.sprint;
            if (!window.confirm(`${name}と、その課題${issues.length}件を消します。よろしいですか？`)) return;
            onDeleteSprint(id);
            setEditingSprint(null);
          }}
          onClose={() => setEditingSprint(null)}
        />
      )}
    </div>
  );
}
