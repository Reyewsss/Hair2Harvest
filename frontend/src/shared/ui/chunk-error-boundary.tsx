// Pages load on demand. After a new version is published, a tab that is still open can ask for a
// page file that no longer exists. Reloading once fetches the new version; if that doesn't help, say so.
import { Component, type ReactNode } from "react";

const RELOADED_KEY = "chunk-reload-at";
const isChunkError = (error: unknown) =>
  /dynamically imported module|importing a module script|Loading chunk|Unable to preload/i.test(String((error as Error)?.message));

export class ChunkErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    if (!isChunkError(error)) return;
    let recent = false;
    try {
      recent = Date.now() - Number(sessionStorage.getItem(RELOADED_KEY)) < 10_000;
      if (!recent) sessionStorage.setItem(RELOADED_KEY, String(Date.now()));
    } catch {
      /* storage unavailable: just show the message below */
    }
    if (!recent) window.location.reload();
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="mx-auto flex max-w-md flex-col items-center gap-3 px-4 py-24 text-center">
        <h1 className="text-xl font-semibold">This page couldn't load</h1>
        <p className="text-muted-foreground">Check your connection, or the site may have just been updated.</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="h-10 rounded-lg bg-primary px-5 text-sm font-medium text-primary-foreground"
        >
          Reload
        </button>
      </div>
    );
  }
}
