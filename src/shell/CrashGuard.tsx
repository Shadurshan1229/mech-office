import { Component, type ReactNode } from "react";
import { TriangleAlert } from "lucide-react";
import { Button } from "../components/Button";
import { Icon } from "../components/Icon";
import { useUi } from "../store/ui";
import { TitleBar } from "./TitleBar";

/** Shown instead of an empty window when the interface fails. The title bar stays, so the window can be moved and closed. */
export class CrashGuard extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state = { error: null as Error | null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  private home = () => {
    useUi.getState().setScreen("launcher");
    this.setState({ error: null });
  };

  override render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="flex h-full flex-col gap-px bg-border-default">
        <TitleBar />
        <main role="alert" className="flex min-h-0 flex-1 flex-col items-center justify-center gap-5 bg-bg-base p-10 text-center">
          <span className="flex size-12 items-center justify-center bg-bg-error-subtle">
            <Icon icon={TriangleAlert} size={24} className="text-text-error" />
          </span>
          <div className="flex flex-col gap-1.5">
            <h1 className="t-display-sm m-0 text-text-primary">This screen stopped working</h1>
            <p className="t-body-sm m-0 text-text-secondary">Your PDFs are not affected. Changes that were not saved as a file may be lost.</p>
          </div>
          <p className="t-mono-sm m-0 max-w-150 break-words text-text-secondary">{error.message}</p>
          <div className="flex gap-2">
            <Button onClick={this.home}>Go to home</Button>
            <Button variant="secondary" onClick={() => window.location.reload()}>
              Restart MECH Office
            </Button>
          </div>
        </main>
      </div>
    );
  }
}
