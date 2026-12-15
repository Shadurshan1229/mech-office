import type { LucideIcon } from "lucide-react";
import { Icon } from "../../components/Icon";

/** Shown in place of the file: why it cannot be shown, or that it is empty. */
export function Message({ icon, title, text, error }: { icon: LucideIcon; title: string; text?: string; error?: boolean }) {
  return (
    <div role={error ? "alert" : undefined} className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 bg-bg-raised p-8 text-center">
      <span className={`flex size-12 items-center justify-center ${error ? "bg-bg-error-subtle" : "bg-bg-hover"}`}>
        <Icon icon={icon} size={24} className={error ? "text-text-error" : "text-icon-default"} />
      </span>
      <div className="flex max-w-110 flex-col gap-1.5">
        <h1 className="t-display-sm m-0 text-text-primary">{title}</h1>
        {text && <p className="t-body-sm m-0 break-words text-text-secondary">{text}</p>}
      </div>
    </div>
  );
}
