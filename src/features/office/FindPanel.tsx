import { useEffect, useRef, useState } from "react";
import { CaseSensitive, ChevronDown, ChevronUp, X } from "lucide-react";
import { Button } from "../../components/Button";
import { ToolButton } from "./OfficeBar";

const FIELD = "t-body-sm h-8 w-52 border border-border-default bg-bg-base px-2.5 text-text-primary placeholder:text-text-muted focus:border-border-signal";

/** Find and replace, over the top right corner of a document. */
export function FindPanel({
  query,
  onQuery,
  at,
  count,
  more,
  matchCase,
  onMatchCase,
  onNext,
  onPrevious,
  onReplace,
  onReplaceAll,
  onClose,
}: {
  query: string;
  onQuery: (query: string) => void;
  /** Of the match that is selected, or -1. */
  at: number;
  count: number;
  /** There are more than `count`. */
  more?: boolean;
  matchCase: boolean;
  onMatchCase: (on: boolean) => void;
  onNext: () => void;
  onPrevious: () => void;
  onReplace?: (text: string) => void;
  onReplaceAll?: (text: string) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.select(), []);
  return (
    <div
      role="search"
      className="absolute top-3 right-5 z-20 flex flex-col gap-2 border border-border-strong bg-bg-base p-2.5"
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        onClose();
      }}
    >
      <div className="flex items-center gap-1">
        <input
          ref={field}
          autoFocus
          aria-label="Find"
          placeholder="Find"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            if (e.shiftKey) onPrevious();
            else onNext();
          }}
          className={FIELD}
        />
        <span className="t-mono-sm w-20 text-center text-text-secondary">{query ? `${at + 1} / ${count}${more ? "+" : ""}` : ""}</span>
        <ToolButton label="Match upper and lower case" icon={CaseSensitive} pressed={matchCase} onClick={() => onMatchCase(!matchCase)} />
        <ToolButton label="Previous" icon={ChevronUp} disabled={count === 0} onClick={onPrevious} />
        <ToolButton label="Next" icon={ChevronDown} disabled={count === 0} onClick={onNext} />
        <ToolButton label="Close" icon={X} onClick={onClose} />
      </div>
      {onReplace && onReplaceAll && (
        <div className="flex items-center gap-1">
          <input aria-label="Replace with" placeholder="Replace with" value={text} onChange={(e) => setText(e.target.value)} className={FIELD} />
          <Button variant="secondary" disabled={count === 0} onClick={() => onReplace(text)}>
            Replace
          </Button>
          <Button variant="secondary" disabled={count === 0} onClick={() => onReplaceAll(text)}>
            Replace all
          </Button>
        </div>
      )}
    </div>
  );
}
