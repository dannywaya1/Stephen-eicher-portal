import React from 'react';
import { RefreshCw, ShieldAlert } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'Unexpected display interruption.',
    };
  }

  handleReload = () => {
    this.setState({ hasError: false, message: '' });
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[var(--bg)] text-[var(--text)] p-6">
          <div className="w-full max-w-md rounded-2xl border border-[var(--line)] bg-[var(--bg-card)] p-7 shadow-2xl text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-[var(--gold)]/15 border border-[var(--gold)]/35 flex items-center justify-center mx-auto text-[var(--gold)]">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <h1 className="font-serif-display text-2xl font-semibold">
              Recovering Your Session
            </h1>
            <p className="text-sm text-[var(--muted)] leading-relaxed">
              The interface encountered a temporary interruption. Your account balance, passes, and settings remain safely saved.
            </p>
            <button
              type="button"
              onClick={this.handleReload}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--gold)] px-5 py-3 text-sm font-semibold text-[#0a0a0c] hover:opacity-90 transition cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              Restore View
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
