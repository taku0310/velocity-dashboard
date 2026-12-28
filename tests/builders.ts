import type { Issue, Sprint } from '../src/types';
import { recomputeSprint } from '../src/utils/sprintCalculations';

export function issue(id: string, over: Partial<Issue> = {}): Issue {
  return {
    id,
    title: `title ${id}`,
    points: 1,
    status: 'To Do',
    assignee: '',
    estimatedHours: 0,
    actualHours: 0,
    labels: [],
    type: 'Task',
    priority: 'Medium',
    ...over,
  };
}

export function sprint(id: string, startDate: string, endDate: string, issues: Issue[] = [], over: Partial<Sprint> = {}): Sprint {
  return recomputeSprint({
    id,
    name: `Sprint ${id}`,
    startDate,
    endDate,
    plannedPoints: 0,
    completedPoints: 0,
    plannedHours: 0,
    actualHours: 0,
    issues,
    burndown: [],
    ...over,
  });
}
