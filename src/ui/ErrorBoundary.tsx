"use client";

import { Component, type ErrorInfo, type ReactNode } from "react";

type Props = {
  children: ReactNode;
  resetKey?: string;
  onReset?: () => void;
  compact?: boolean;
};

type State = { failed: boolean };

export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    try {
      console.error("pm169 screen error", error, info?.componentStack);
    } catch {
      /* ignore */
    }
  }

  componentDidUpdate(prev: Props) {
    if (this.state.failed && prev.resetKey !== this.props.resetKey) this.setState({ failed: false });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className={"crash-guard" + (this.props.compact ? " compact" : "")} role="alert">
        <div className="crash-card">
          <strong>Bir ekran hatası oluştu</strong>
          <span className="muted">Kayıtların güvende. Ana ekrana dönüp devam edebilirsin.</span>
          <button
            type="button"
            className="primary"
            onClick={() => {
              try {
                this.props.onReset?.();
              } catch {
                /* ignore */
              }
              this.setState({ failed: false });
            }}
          >
            Yeniden Dene / Ana Ekrana Dön
          </button>
        </div>
      </div>
    );
  }
}
