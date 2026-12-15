import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { Icon } from "./Icon";

/**
 * Window over the app (Figma 135:2546). The browser's own dialog keeps the focus inside and
 * closes on Escape. A click outside does not close it: work would be lost by accident.
 */
export function Modal({
  title,
  hint,
  onClose,
  children,
}: {
  title: string;
  hint: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    // The dialog starts on its first button. A field that is marked for it goes first.
    el.querySelector<HTMLElement>("[data-first]")?.focus();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="m-auto w-150 border border-border-strong bg-bg-base p-0 text-text-primary backdrop:bg-bg-scrim focus-visible:outline-none"
    >
      <header className="flex items-center gap-3 pt-4 pr-3.5 pb-4 pl-5">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 className="t-display-sm m-0">{title}</h2>
          <p className="t-mono-caps text-text-secondary">{hint}</p>
        </div>
        <button
          type="button"
          aria-label="Close"
          onClick={onClose}
          className="flex size-7 shrink-0 items-center justify-center text-icon-default transition-colors duration-150 hover:bg-bg-hover"
        >
          <Icon icon={X} />
        </button>
      </header>
      <div aria-hidden className="h-px bg-border-default" />
      {children}
    </dialog>
  );
}
