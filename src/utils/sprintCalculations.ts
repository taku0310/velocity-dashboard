import type { BurndownData, Issue, Sprint } from '../types';
import { dayEnd, dayStart } from './dates';

// スプリントの実績に数える、完了日の上限
export function completionLimit(sprint: Sprint): number {
  if (sprint.active) return Number.POSITIVE_INFINITY;
  return new Date(sprint.closedAt ?? sprint.endDate).getTime();
}

export function isCompletedSprint(sprint: Sprint, now = new Date()): boolean {
  return completionLimit(sprint) <= now.getTime();
}

// このスプリントの実績として数える課題か。持ち越した課題は、完了したスプリントでだけ数える。
// 完了日が分からない Done は、数える。
export function isCompletedIn(issue: Issue, sprint: Sprint): boolean {
  if (issue.status !== 'Done') return false;
  if (!issue.completionDate) return true;
  const at = new Date(issue.completionDate).getTime();
  return at >= dayStart(new Date(sprint.startDate)).getTime() && at <= completionLimit(sprint);
}

function calculateBurndown(sprint: Sprint, plannedPoints: number): BurndownData[] {
  const dayMs = 1000 * 60 * 60 * 24;
  const start = new Date(sprint.startDate);
  const sprintDays = Math.max(
    1,
    Math.ceil((new Date(sprint.endDate).getTime() - start.getTime()) / dayMs),
  );
  const completed = sprint.issues.filter((i) => isCompletedIn(i, sprint));
  const burndown: BurndownData[] = [];

  for (let day = 0; day <= sprintDays; day++) {
    const checkDate = new Date(start);
    checkDate.setDate(checkDate.getDate() + day);
    // 最終日の点は、予定日を過ぎてから終わった分も含めて、実績と同じ値にする。
    const points = completed
      .filter(
        (i) =>
          day === sprintDays ||
          (i.completionDate && new Date(i.completionDate).getTime() <= checkDate.getTime()),
      )
      .reduce((s, i) => s + i.points, 0);
    burndown.push({
      day,
      remaining: Math.max(0, plannedPoints - points),
      ideal: Math.max(0, plannedPoints - (plannedPoints / sprintDays) * day),
    });
  }
  return burndown;
}

// スプリント内の課題に応じて、集計値とバーンダウンを計算
export function recomputeSprint(sprint: Sprint): Sprint {
  const plannedPoints = sprint.issues.reduce((s, i) => s + i.points, 0);
  const completedPoints = sprint.issues
    .filter((i) => isCompletedIn(i, sprint))
    .reduce((s, i) => s + i.points, 0);
  const plannedHours = sprint.issues.reduce((s, i) => s + i.estimatedHours, 0);
  const actualHours = sprint.issues.reduce((s, i) => s + i.actualHours, 0);
  return {
    ...sprint,
    plannedPoints,
    completedPoints,
    plannedHours: Math.round(plannedHours * 10) / 10,
    actualHours: Math.round(actualHours * 10) / 10,
    burndown: calculateBurndown(sprint, plannedPoints),
  };
}

// 今日から14日間の、空のスプリントを生成
export function createEmptySprint(name: string): Sprint {
  const end = new Date();
  end.setDate(end.getDate() + 13);
  const empty: Sprint = {
    id: `sprint-${Date.now()}`,
    name,
    startDate: dayStart(new Date()).toISOString(),
    endDate: dayEnd(end).toISOString(),
    plannedPoints: 0,
    completedPoints: 0,
    plannedHours: 0,
    actualHours: 0,
    issues: [],
    burndown: [],
  };
  return recomputeSprint(empty);
}

// 空の課題を生成
export function createEmptyIssue(sprintStartDate: string, sprintEndDate: string): Issue {
  return {
    id: `LOCAL-${Date.now()}`,
    title: '',
    points: 0,
    status: 'To Do',
    assignee: '',
    estimatedHours: 0,
    actualHours: 0,
    labels: [],
    type: 'Task',
    priority: 'Medium',
    startDate: sprintStartDate,
    dueDate: sprintEndDate,
  };
}
