import { useCallback, useEffect, useState } from 'react';
import type { Issue, Sprint } from '../types';
import { sortSprints, updateIssues, withCompletionDate } from '../utils/dataset';
import { recomputeSprint } from '../utils/sprintCalculations';
import { readDataset, removeDataset, writeDataset } from '../utils/storage';
import type { SprintSource } from './useSprintData';

interface State {
  scope: string | null;
  sprints: Sprint[];
  hasLocalEdits: boolean;
}

const EMPTY: State = { scope: null, sprints: [], hasLocalEdits: false };

// 取得したデータに、画面での編集を重ねて持つ。編集は、データの持ち主ごとにブラウザへ保存する。
export function useDataset(source: SprintSource | null) {
  const [state, setState] = useState<State>(EMPTY);

  useEffect(() => {
    setState((prev) => {
      if (!source) return EMPTY;
      // 編集があるあいだは、取り直したデータで消さない
      if (prev.scope === source.scope && prev.hasLocalEdits) return prev;
      const saved = prev.scope === source.scope ? null : readDataset(source.scope);
      return {
        scope: source.scope,
        sprints: saved ?? source.sprints,
        hasLocalEdits: saved !== null,
      };
    });
  }, [source]);

  useEffect(() => {
    if (state.scope && state.hasLocalEdits) writeDataset(state.scope, state.sprints);
  }, [state]);

  const edit = useCallback((change: (sprints: Sprint[]) => Sprint[]) => {
    setState((prev) => ({ ...prev, sprints: change(prev.sprints), hasLocalEdits: true }));
  }, []);

  const addIssue = useCallback(
    (sprintId: string, issue: Issue) =>
      edit((sprints) =>
        sprints.map((s) =>
          s.id === sprintId
            ? recomputeSprint({ ...s, issues: [...s.issues, withCompletionDate(issue, s)] })
            : s,
        ),
      ),
    [edit],
  );

  const editIssues = useCallback(
    (updates: Map<string, Partial<Issue>>) => edit((sprints) => updateIssues(sprints, updates)),
    [edit],
  );

  // sprintId が null なら、どのスプリントからも消す
  const deleteIssue = useCallback(
    (sprintId: string | null, issueId: string) =>
      edit((sprints) =>
        sprints.map((s) =>
          sprintId === null || s.id === sprintId
            ? recomputeSprint({ ...s, issues: s.issues.filter((i) => i.id !== issueId) })
            : s,
        ),
      ),
    [edit],
  );

  // 同じ ID があれば置き換え、なければ加える
  const saveSprint = useCallback(
    (sprint: Sprint) =>
      edit((sprints) =>
        sortSprints([...sprints.filter((s) => s.id !== sprint.id), recomputeSprint(sprint)]),
      ),
    [edit],
  );

  const deleteSprint = useCallback(
    (sprintId: string) => edit((sprints) => sprints.filter((s) => s.id !== sprintId)),
    [edit],
  );

  const importDataset = useCallback((sprints: Sprint[]) => edit(() => sprints), [edit]);

  const resetToSource = useCallback(() => {
    if (!source) return;
    removeDataset(source.scope);
    setState({ ...source, hasLocalEdits: false });
  }, [source]);

  return {
    ...state,
    // source が替わった直後は、まだ前のデータを持っている
    ready: source !== null && state.scope === source.scope,
    addIssue,
    editIssues,
    deleteIssue,
    saveSprint,
    deleteSprint,
    importDataset,
    resetToSource,
  };
}
