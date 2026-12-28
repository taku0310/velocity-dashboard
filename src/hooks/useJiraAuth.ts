import { useCallback, useState } from 'react';
import { JiraApiService } from '../services/jiraApi';
import type { JiraCredentials } from '../types';

const STORAGE_KEYS = {
  email: 'jira-email',
  token: 'jira-token',
  instanceUrl: 'jira-instance-url',
  boardId: 'jira-board-id',
};

function restore(): JiraCredentials | null {
  const email = sessionStorage.getItem(STORAGE_KEYS.email);
  const token = sessionStorage.getItem(STORAGE_KEYS.token);
  const instanceUrl = sessionStorage.getItem(STORAGE_KEYS.instanceUrl);
  const boardId = sessionStorage.getItem(STORAGE_KEYS.boardId);
  return email && token && instanceUrl && boardId ? { email, token, instanceUrl, boardId } : null;
}

export function useJiraAuth() {
  const [credentials, setCredentials] = useState<JiraCredentials | null>(restore);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const authenticate = useCallback(async (creds: JiraCredentials): Promise<boolean> => {
    setLoading(true);
    setError(null);
    try {
      await new JiraApiService(creds).verifyAuth();
      sessionStorage.setItem(STORAGE_KEYS.email, creds.email);
      sessionStorage.setItem(STORAGE_KEYS.token, creds.token);
      sessionStorage.setItem(STORAGE_KEYS.instanceUrl, creds.instanceUrl);
      sessionStorage.setItem(STORAGE_KEYS.boardId, creds.boardId);
      setCredentials(creds);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : '不明なエラーが発生しました。');
      return false;
    } finally {
      setLoading(false);
    }
  }, []);

  const logout = useCallback(() => {
    Object.values(STORAGE_KEYS).forEach((k) => sessionStorage.removeItem(k));
    setCredentials(null);
    setError(null);
  }, []);

  return { loading, error, credentials, authenticate, logout };
}
