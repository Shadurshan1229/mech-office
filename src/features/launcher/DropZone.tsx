import { FolderOpen, Upload } from "lucide-react";
import { Button } from "../../components/Button";
import { Icon } from "../../components/Icon";
import { pickAndOpen } from "../../shell/openFiles";
import { MOD_LABEL } from "../../shell/platform";
import { useUi } from "../../store/ui";

/** Drop zone (Figma 127:686). Drops are accepted anywhere on the window; this is the visible target. */
export function DropZone() {
  const dragging = useUi((s) => s.dragging);
  return (
    <section
      className={`flex w-full items-center gap-5 border border-dashed p-7 transition-colors duration-150 ${
        dragging ? "border-border-signal bg-bg-signal-subtle" : "border-border-strong bg-bg-base"
      }`}
    >
      <span className="flex size-12 shrink-0 items-center justify-center bg-bg-signal-subtle">
        <Icon icon={Upload} size={24} className="text-icon-active" />
      </span>
      <div className="flex flex-col gap-1">
        <p className="t-label-lg text-text-primary">Drop files here</p>
        <p className="t-body-sm text-text-secondary">PDF, Word, PowerPoint, Excel, Markdown, code and images. Nothing leaves this machine.</p>
      </div>
      <span className="flex-1" />
      <span className="t-mono-caps text-text-secondary whitespace-nowrap">{MOD_LABEL} O</span>
      <Button variant="primary" icon={FolderOpen} onClick={() => void pickAndOpen()}>
        Open file
      </Button>
    </section>
  );
}
