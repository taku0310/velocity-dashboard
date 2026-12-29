// 手元のサーバー（/api/report）が画面に渡す形。
import type { Drift, Evidence } from './drift';

// drift: 開いている差分がある / stale: 確認のあとに変わった / unchecked: 使える記録がない / clean: 差分なし
export type PlanStatus = 'drift' | 'stale' | 'unchecked' | 'clean';

export type LinkedEvidence = Evidence & { url: string };
export type LinkedDrift = Omit<Drift, 'evidence'> & { evidence: LinkedEvidence[] };

export interface PlanReport {
  repo: string;
  path: string;
  url: string;
  title: string;
  ref: { sha: string; pr?: { number: number; title: string; url: string; branch: string } };
  done: number;
  total: number;
  status: PlanStatus;
  checkedAt: string | null;
  open: LinkedDrift[];
  accepted: LinkedDrift[];
  unverified: string[];
  staleReasons: string[];
  recordErrors: string[];
}

export interface Report {
  fetchedAt: string;
  plans: PlanReport[];
  failures: { repo: string; reason: string }[];
  empty: string[];
}

const RANK: Record<PlanStatus, number> = { drift: 0, stale: 1, unchecked: 2, clean: 3 };
const fileName = (p: PlanReport) => p.path.split('/').pop() ?? '';

// 同じ状態の中は、ファイル名の日付が新しい順。
export function sortPlans(plans: PlanReport[]): PlanReport[] {
  return [...plans].sort((a, b) => RANK[a.status] - RANK[b.status] || fileName(b).localeCompare(fileName(a)));
}
