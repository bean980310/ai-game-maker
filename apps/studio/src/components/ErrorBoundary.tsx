import { isTauri } from "@tauri-apps/api/core";
import { Component, type ErrorInfo, type ReactNode } from "react";
import { exportDiagnostics, logDiagnostic } from "../lib/diagnostics";
import { showMessage } from "../lib/dialogs";

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("UI error", error, info.componentStack);
    logDiagnostic("error", error.message, info.componentStack ?? undefined);
  }

  private saveBundle = async (): Promise<void> => {
    try {
      const path = await exportDiagnostics();
      if (path) await showMessage(`진단 번들을 저장했습니다.\n${path}`);
    } catch (error) {
      await showMessage(
        `진단 번들을 저장하지 못했습니다.\n${
          error instanceof Error ? error.message : String(error)
        }`,
        "진단 번들",
      );
    }
  };

  render(): ReactNode {
    if (this.state.error) {
      return (
        <div className="editor-loading">
          <div className="brand-mark">AG</div>
          <h1>예기치 않은 오류가 발생했습니다</h1>
          <pre className="editor-error">
            {this.state.error.message}
            {"\n\n"}
            작업 내용은 자동 저장되어 있을 수 있습니다. 앱을 다시 시작한 뒤 프로젝트를 열어
            주세요.
          </pre>
          <div className="error-actions">
            <button
              type="button"
              className="toolbar-button primary"
              onClick={() => window.location.reload()}
            >
              다시 시작
            </button>
            {isTauri() && (
              <button
                type="button"
                className="toolbar-button"
                onClick={() => void this.saveBundle()}
              >
                진단 번들 저장…
              </button>
            )}
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
