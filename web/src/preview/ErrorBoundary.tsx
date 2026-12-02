// If one screen breaks, the rest of the app stays up and says so, instead of going blank.
import { Component, type ReactNode } from "react";

export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error("A screen failed to draw:", error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <p role="alert" className="panel mx-auto max-w-xl p-6 text-center text-ink">
        This screen hit a problem. Try another screen, or reload the page.
      </p>
    );
  }
}
