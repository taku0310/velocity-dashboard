import type { Report } from '../shared/report';
import type { GitHub } from './github';
import { buildReport } from './report';

const KEEP_MS = 5 * 60 * 1000;

// 読み取りの結果を5分覚える。読めなかったリポジトリがある結果は覚えない。
export function createReporter({ repos, github, now = Date.now }: { repos: () => string[]; github: GitHub; now?: () => number }) {
  let kept: { at: number; key: string; report: Report } | null = null;
  return async (fresh: boolean): Promise<Report> => {
    const names = repos();
    const key = names.join();
    if (!fresh && kept && kept.key === key && now() - kept.at < KEEP_MS) return kept.report;
    const at = now();
    const report = await buildReport(names, github);
    kept = report.failures.length === 0 ? { at, key, report } : null;
    return report;
  };
}
