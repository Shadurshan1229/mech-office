import { FolderOpen, Upload } from "lucide-react";
import { Button } from "../../components/Button";
import { Icon } from "../../components/Icon";
import { MOD_LABEL } from "../../shell/platform";

/** Drop zone (Figma 127:686). Static in Phase 1: drop and Open file are wired in Phase 2. */
export function DropZone() {
  return (
    <section className="flex w-full items-center gap-5 border border-dashed border-border-strong bg-bg-base p-7">
      <span className="flex size-12 shrink-0 items-center justify-center bg-bg-signal-subtle">
        <Icon icon={Upload} size={24} className="text-icon-active" />
      </span>
      <div className="flex flex-col gap-1">
        <p className="t-label-lg text-text-primary">Drop PDFs or images here</p>
        <p className="t-body-sm text-text-secondary">Opens instantly. Nothing leaves this machine.</p>
      </div>
      <span className="flex-1" />
      <span className="t-mono-caps text-text-muted">{MOD_LABEL} O</span>
      <Button variant="primary" icon={FolderOpen}>
        Open file
      </Button>
    </section>
  );
}
