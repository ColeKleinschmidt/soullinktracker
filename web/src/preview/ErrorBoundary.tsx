// If one screen breaks, the rest of the app stays up and says so, instead of going blank.
import { Component, type ReactNode } from "react";

/** A screen's file that could not be fetched (the site was updated since this page was opened, or the connection dropped): not a fault in the screen itself. */
const fetchFailure = (error: unknown) => /dynamically imported module|importing a module script|loading chunk|failed to fetch/i.test(String((error as Error)?.message ?? error));

export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean; fetching: boolean }> {
  state = { failed: false, fetching: false };

  static getDerivedStateFromError(error: unknown) {
    return { failed: true, fetching: fetchFailure(error) };
  }

  componentDidCatch(error: unknown) {
    console.error("A screen failed to draw:", error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <p role="alert" className="panel mx-auto max-w-xl p-6 text-center text-ink">
        {this.state.fetching
          ? "This screen could not be fetched: the site may have been updated, or the connection dropped. Reload the page to get it (a game you are playing is kept where it is and picks up from there)."
          : "This screen hit a problem. Try another screen, or reload the page."}
      </p>
    );
  }
}
