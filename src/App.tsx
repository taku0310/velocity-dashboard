import { useState } from 'react';
import { LoginForm } from './components/LoginForm';
import { Dashboard } from './components/Dashboard';
import { LoadingSpinner } from './components/LoadingSpinner';
import { ErrorBoundary } from './components/ErrorBoundary';
import { useJiraAuth } from './hooks/useJiraAuth';
import { useSprintData } from './hooks/useSprintData';
import { useDataset } from './hooks/useDataset';
import { clearCache, removeDataset, scopeOf } from './utils/storage';

const envMock = import.meta.env.VITE_DATA_SOURCE === 'mock';
const useMockFallback = import.meta.env.VITE_USE_MOCK_FALLBACK !== 'false';

export default function App() {
  const auth = useJiraAuth();
  const [mockMode, setMockMode] = useState(false);
  const signedIn = mockMode || auth.credentials !== null;

  const data = useSprintData({
    enabled: signedIn,
    mock: mockMode || envMock,
    credentials: auth.credentials,
    fallbackToMock: useMockFallback,
  });
  const dataset = useDataset(data.source);

  // 次に使う人に見せないように、取得したデータと編集も消す
  const logout = () => {
    if (
      dataset.hasLocalEdits &&
      !window.confirm('ログアウトすると、このブラウザに保存した編集も消えます。よろしいですか？')
    ) {
      return;
    }
    clearCache();
    if (auth.credentials) removeDataset(scopeOf(auth.credentials));
    if (dataset.scope) removeDataset(dataset.scope);
    setMockMode(false);
    auth.logout();
  };

  if (!signedIn) {
    return (
      <LoginForm
        onLogin={auth.authenticate}
        onMockMode={() => setMockMode(true)}
        loading={auth.loading}
        error={auth.error}
      />
    );
  }

  if (!data.source && !data.loading) {
    return (
      <ErrorBoundary
        error={data.message ?? 'スプリントデータが見つかりません'}
        retry={data.refetch}
        onLogout={logout}
      />
    );
  }

  if (!dataset.ready) {
    return <LoadingSpinner message="スプリントデータを取得中…" />;
  }

  return (
    <Dashboard
      key={dataset.scope}
      sprints={dataset.sprints}
      hasLocalEdits={dataset.hasLocalEdits}
      onAddIssue={dataset.addIssue}
      onEditIssues={dataset.editIssues}
      onDeleteIssue={dataset.deleteIssue}
      onSaveSprint={dataset.saveSprint}
      onDeleteSprint={dataset.deleteSprint}
      onResetToSource={dataset.resetToSource}
      onImportDataset={dataset.importDataset}
      onLogout={logout}
      onRefresh={data.refetch}
      warning={data.message}
    />
  );
}
