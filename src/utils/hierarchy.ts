import type { Issue } from '../types';

// 親 ID（直接親が無ければ Epic ID を仮想親として扱う）
export function effectiveParentId(issue: Issue, idSet: Set<string>): string | undefined {
  if (issue.parentId && idSet.has(issue.parentId)) return issue.parentId;
  // Epic 配下: 自身が Epic でない & epicId が存在課題を指す場合のみ
  if (issue.type !== 'Epic' && issue.epicId && idSet.has(issue.epicId)) return issue.epicId;
  return undefined;
}

// 指定 ID の子孫課題 ID 一覧を返す（自身は含まない）
export function getDescendantIds(issues: Issue[], id: string): Set<string> {
  const idSet = new Set(issues.map((i) => i.id));
  const result = new Set<string>();
  const stack = [id];
  while (stack.length > 0) {
    const current = stack.pop()!;
    for (const i of issues) {
      const parent = effectiveParentId(i, idSet);
      if (parent === current && !result.has(i.id)) {
        result.add(i.id);
        stack.push(i.id);
      }
    }
  }
  return result;
}

// child を newParent の子にできるか（循環や自己参照を弾く）
export function canSetParent(
  issues: Issue[],
  childId: string,
  newParentId: string | undefined,
): boolean {
  if (!newParentId) return true;
  if (childId === newParentId) return false;
  const descendants = getDescendantIds(issues, childId);
  return !descendants.has(newParentId);
}

// 親→子の DFS 順に並べた配列（深さ情報付き）
export interface HierarchyRow {
  issue: Issue;
  depth: number;
}

// 兄弟は order の昇順、order が無いものは id の昇順
function sortSiblings(arr: Issue[]): Issue[] {
  return [...arr].sort((a, b) => {
    const ao = a.order ?? Number.POSITIVE_INFINITY;
    const bo = b.order ?? Number.POSITIVE_INFINITY;
    if (ao !== bo) return ao - bo;
    return a.id.localeCompare(b.id);
  });
}

// 同じ ID や輪になった親子があっても、どの課題も1回ずつ出す。
export function buildHierarchy(issues: Issue[]): HierarchyRow[] {
  const idSet = new Set(issues.map((i) => i.id));
  const byParent = new Map<string | undefined, Issue[]>();

  for (const issue of issues) {
    const key = effectiveParentId(issue, idSet);
    if (!byParent.has(key)) byParent.set(key, []);
    byParent.get(key)!.push(issue);
  }

  // 各親の子をソート
  for (const [k, list] of byParent) {
    byParent.set(k, sortSiblings(list));
  }

  const rows: HierarchyRow[] = [];
  const seen = new Set<string>();
  const visit = (list: Issue[], depth: number) => {
    for (const issue of list) {
      if (seen.has(issue.id)) continue;
      seen.add(issue.id);
      rows.push({ issue, depth });
      visit(byParent.get(issue.id) ?? [], depth + 1);
    }
  };
  visit(byParent.get(undefined) ?? [], 0);
  // 輪になっていて、どのルートからも届かない課題
  visit(sortSiblings(issues), 0);
  return rows;
}

// 兄弟一覧を返す（指定課題の effectiveParent を共有する課題、自身を含む、ソート済み）
export function getSiblings(issues: Issue[], issueId: string): Issue[] {
  const idSet = new Set(issues.map((i) => i.id));
  const me = issues.find((i) => i.id === issueId);
  if (!me) return [];
  const parent = effectiveParentId(me, idSet);
  const siblings = issues.filter((i) => effectiveParentId(i, idSet) === parent);
  return sortSiblings(siblings);
}

// moved を ref の上か下に入れたときの、兄弟全員の新しい order
export function reorderSiblings(
  siblings: Issue[],
  movedId: string,
  refId: string,
  position: 'above' | 'below',
): Map<string, number> {
  const ids = sortSiblings(siblings)
    .map((s) => s.id)
    .filter((id) => id !== movedId);
  const ref = ids.indexOf(refId);
  if (ref < 0) return new Map();
  ids.splice(position === 'above' ? ref : ref + 1, 0, movedId);
  return new Map(ids.map((id, i) => [id, i]));
}
