import { useCallback, useEffect, useRef, useState } from 'react';
import { JiraApiService } from '../services/jiraApi';
import { generateMockSprintData } from '../services/mockDataGenerator';
import type { JiraCredentials, Sprint } from '../types';
import { MOCK_SCOPE, readDataset, scopeOf } from '../utils/storage';

// 取得したデータと、その持ち主（モック、またはサイト・アカウント・ボード）
export interface SprintSource {
  scope: string;
  sprints: Sprint[];
}

interface UseSprintDataOptions {
  enabled: boolean; // ログイン前は読まない
  mock: boolean;
  credentials: JiraCredentials | null;
  fallbackToMock: boolean;
}

interface State {
  source: SprintSource | null;
  loading: boolean;
  message: string | null; // 取得の失敗や注意
}

const mockSource = (): SprintSource => ({ scope: MOCK_SCOPE, sprints: generateMockSprintData() });

export function useSprintData(options: UseSprintDataOptions) {
  const { enabled, mock, credentials, fallbackToMock } = options;
  const [state, setState] = useState<State>({ source: null, loading: true, message: null });
  const [reloadCounter, setReloadCounter] = useState(0);
  const freshRef = useRef(false);

  // キャッシュを使わずに取り直す
  const refetch = useCallback(() => {
    freshRef.current = true;
    setReloadCounter((n) => n + 1);
  }, []);

  useEffect(() => {
    const fresh = freshRef.current;
    freshRef.current = false;
    if (!enabled) {
      setState({ source: null, loading: true, message: null });
      return;
    }
    if (mock || !credentials) {
      setState({ source: mockSource(), loading: false, message: null });
      return;
    }

    let cancelled = false;
    const scope = scopeOf(credentials);
    // 表示中のデータは、取り直すあいだも残す
    setState((prev) => ({ ...prev, loading: true }));
    new JiraApiService(credentials).fetchSprintsWithIssues({ fresh }).then(
      ({ sprints, warning }) => {
        if (!cancelled) setState({ source: { scope, sprints }, loading: false, message: warning });
      },
      (err) => {
        if (cancelled) return;
        const reason = err instanceof Error ? err.message : 'データの取得に失敗しました';
        setState((prev): State => {
          if (prev.source?.scope === scope) {
            return { ...prev, loading: false, message: `${reason} - 前に取得したデータを表示しています` };
          }
          const saved = readDataset(scope);
          if (saved) {
            return {
              source: { scope, sprints: saved },
              loading: false,
              message: `${reason} - 保存した編集を表示しています`,
            };
          }
          if (fallbackToMock) {
            return {
              source: mockSource(),
              loading: false,
              message: `${reason} - モックデータで継続表示しています`,
            };
          }
          return { source: null, loading: false, message: reason };
        });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [enabled, mock, credentials, fallbackToMock, reloadCounter]);

  return { ...state, refetch };
}
