import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryProps {
  title: string;
  children: React.ReactNode;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

/**
 * Isolates runtime rendering errors in feature windows (e.g. CircuitWindow / WaveformWindow)
 * so a corrupted state or unexpected exception never white-screens the whole app (BUG-05).
 */
export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || '未知執行錯誤',
    };
  }

  private handleReset = () => {
    this.setState({ hasError: false, message: '' });
    this.props.onReset?.();
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="error-boundary-card" role="alert">
        <div className="error-boundary-head">
          <AlertTriangle size={18} color="#f87171" />
          <strong>{this.props.title}發生錯誤</strong>
        </div>
        <p className="error-boundary-msg">{this.state.message}</p>
        <button type="button" className="code-btn primary" onClick={this.handleReset}>
          <RefreshCw size={13} />
          重新載入此視窗
        </button>
      </div>
    );
  }
}
