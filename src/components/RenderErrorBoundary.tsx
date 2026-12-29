import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

// React の本物のエラーバウンダリ。描画時の例外をキャッチして
// 空白の画面を防ぐ。
export class RenderErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // 開発時にスタックを確認するためコンソールにも残す
    console.error('Render error:', error, info.componentStack);
  }

  handleReset = (): void => {
    this.setState({ error: null });
  };

  render(): ReactNode {
    if (this.state.error) {
      return (
        <div role="alert" className="mx-auto mt-16 max-w-xl border-l-4 border-mark bg-white p-6">
          <h2 className="text-xl font-bold">画面を表示できませんでした</h2>
          <pre className="my-4 whitespace-pre-wrap break-words text-sm">{this.state.error.message}</pre>
          <button type="button" onClick={this.handleReset} className="rounded bg-ink px-4 py-2 font-bold text-white">
            もう一度表示する
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
