import { Component, type ErrorInfo, type ReactNode } from 'react';

export class ErrorBoundary extends Component<{ children: ReactNode; page?: boolean }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('RosterNex render error', error, info.componentStack);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <section role="alert" className="mx-auto my-8 max-w-lg space-y-3 rounded-md border bg-card p-5">
        <h1 className="text-lg font-semibold">{this.props.page ? 'This page could not be displayed' : 'RosterNex could not start'}</h1>
        <p className="text-sm text-muted-foreground">Reload the current page to try again.</p>
        <button type="button" className="rounded-md border px-3 py-2 text-sm" onClick={() => window.location.reload()}>
          Reload page
        </button>
      </section>
    );
  }
}
