import { useEffect, useMemo, useRef, type CSSProperties } from "react";
import { MAX_LINES, splitLines } from "../../lib/codeText";
import { colour, languageOfFile } from "./highlight";
import "./document.css";

/** Lines are drawn in groups. The browser skips groups that are out of view. */
const GROUP = 200;
const LINE_H = 20;

type Props = { name: string; text: string; wrap: boolean; onFacts: (facts: string) => void };

/** Code and plain text with line numbers. `name` decides the colours. */
export function CodePreview({ name, text, wrap, onFacts }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const { groups, count, shown } = useMemo(() => {
    const plain = text.replace(/\r\n?/g, "\n").replace(/\n$/, "");
    const all = splitLines(colour(plain, languageOfFile(name)));
    const lines = all.slice(0, MAX_LINES).map((line, i) => `<div class="code-line" data-line="${i + 1}">${line || "\n"}</div>`);
    const groups = Array.from({ length: Math.ceil(lines.length / GROUP) }, (_, i) => lines.slice(i * GROUP, (i + 1) * GROUP).join(""));
    return { groups, count: all.length, shown: lines.length };
  }, [name, text]);

  useEffect(() => {
    const lines = `${count.toLocaleString("en-US")} ${count === 1 ? "LINE" : "LINES"}`;
    onFacts(shown < count ? `${lines}   ·   FIRST ${shown.toLocaleString("en-US")} SHOWN` : lines);
  }, [count, shown, onFacts]);
  useEffect(() => scroller.current!.focus({ preventScroll: true }), []);

  return (
    <div ref={scroller} tabIndex={0} className="min-w-0 flex-1 overflow-auto bg-bg-raised focus-visible:outline-none">
      <div className={`code-page ${wrap ? "code-wrap" : ""}`} style={{ "--digits": String(shown).length } as CSSProperties}>
        {groups.map((html, i) => (
          <div
            key={i}
            className="code-group"
            style={{ containIntrinsicBlockSize: `auto ${Math.min(GROUP, shown - i * GROUP) * LINE_H}px` }}
            dangerouslySetInnerHTML={{ __html: html }}
          />
        ))}
      </div>
    </div>
  );
}
