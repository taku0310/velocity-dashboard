import type { JiraCredentials, Sprint } from '../types';
import { parseDataset } from './dataset';

// Jira から取得した内容のキャッシュと、画面での編集。どちらも、サイト・アカウント・ボードごとに分ける。
export const CACHE_PREFIX = 'velocity-dashboard-cache';
const DATASET_PREFIX = 'velocity-dashboard-dataset-v2';
// 以前の形式。いつもモックデータを読み込んでいたので、その編集はモックのものとして引き継ぐ。
const LEGACY_DATASET_KEY = 'velocity-dashboard-dataset-v1';

export const MOCK_SCOPE = 'mock';

export function scopeOf(credentials: JiraCredentials): string {
  const site = credentials.instanceUrl.trim().replace(/\/+$/, '').toLowerCase();
  const parts = [site, credentials.email.trim().toLowerCase(), credentials.boardId.trim()];
  return parts.map(encodeURIComponent).join('|');
}

const datasetKey = (scope: string) => `${DATASET_PREFIX}:${scope}`;

export function readDataset(scope: string): Sprint[] | null {
  try {
    const raw =
      localStorage.getItem(datasetKey(scope)) ??
      (scope === MOCK_SCOPE ? localStorage.getItem(LEGACY_DATASET_KEY) : null);
    return raw ? parseDataset(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function writeDataset(scope: string, sprints: Sprint[]): void {
  try {
    localStorage.setItem(datasetKey(scope), JSON.stringify(sprints));
  } catch {
    // 容量超過などはスキップ
  }
}

export function removeDataset(scope: string): void {
  try {
    localStorage.removeItem(datasetKey(scope));
    if (scope === MOCK_SCOPE) localStorage.removeItem(LEGACY_DATASET_KEY);
  } catch {
    // noop
  }
}

export function clearCache(): void {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(CACHE_PREFIX)) localStorage.removeItem(key);
    }
  } catch {
    // noop
  }
}
