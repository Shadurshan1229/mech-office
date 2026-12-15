import { useState } from "react";

const BOX = "t-mono-sm w-full min-w-0 border bg-bg-base px-2.5 py-2 text-text-primary placeholder:text-text-muted";

/**
 * Text input that reports its value on Enter or when it loses focus, so half-typed text never
 * reaches the document. Escape puts the old value back. `commit` can return what is wrong.
 */
export function DraftInput({
  value,
  commit,
  label,
  className = "",
  numeric,
  onError,
}: {
  value: string;
  commit: (text: string) => string | void;
  label: string;
  className?: string;
  numeric?: boolean;
  onError?: (message: string | null) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);

  const finish = (text: string | null) => {
    const error = text === null || text === value ? undefined : commit(text);
    setInvalid(Boolean(error));
    onError?.(error ?? null);
    // Wrong text stays visible so it can be corrected.
    if (!error) setDraft(null);
  };

  return (
    <input
      aria-label={label}
      aria-invalid={invalid}
      value={draft ?? value}
      inputMode={numeric ? "numeric" : undefined}
      spellCheck={false}
      onChange={(e) => setDraft(e.target.value)}
      onFocus={(e) => e.target.select()}
      onBlur={() => finish(draft)}
      onKeyDown={(e) => {
        if (e.key === "Enter") finish(draft);
        if (e.key === "Escape") finish(null);
      }}
      className={`${BOX} ${invalid ? "border-border-error" : "border-border-default"} ${className}`}
    />
  );
}

/** Labelled text field (Figma 129:1312, "FILE NAME"). */
export function Field({ label, value, commit }: { label: string; value: string; commit: (text: string) => string | void }) {
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-1.5">
      <span className="t-mono-caps text-text-muted">{label.toUpperCase()}</span>
      <DraftInput label={label} value={value} commit={commit} onError={setError} />
      {error && (
        <span role="alert" className="t-body-sm text-text-error">
          {error}
        </span>
      )}
    </div>
  );
}
