import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useDocuments, type OpenDocument } from "../../../store/documents";
import { useSettings } from "../../../store/settings";
import { PaperThumb } from "./PaperThumb";

/** Every row has the same height, whatever the page's shape. */
const LOOK = {
  comfortable: { rowH: 158, zoom: 1, column: "w-35", row: "w-27.5" },
  compact: { rowH: 96, zoom: 0.5, column: "w-28", row: "w-20" },
};
const GAP = 6;
const OVERSCAN = 3;
const NO_THUMBS: string[] = [];

/** Page thumbnails. Only rows near the viewport are mounted, so long documents stay light. */
export function ThumbColumn({ doc }: { doc: OpenDocument }) {
  const { docId, page, pageCount, pageSizes } = doc;
  const thumbs = useDocuments((s) => s.thumbs[docId]) ?? NO_THUMBS;
  const goToPage = useDocuments((s) => s.goToPage);
  const { rowH, zoom, column, row } = LOOK[useSettings((s) => s.settings.density)];
  const stride = rowH + GAP;
  const list = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, height: 0 });

  useLayoutEffect(() => {
    const el = list.current!;
    const observer = new ResizeObserver(() => setView((v) => ({ ...v, height: el.clientHeight })));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Keep the current page's thumbnail in view.
  useEffect(() => {
    const el = list.current!;
    const top = page * stride;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + rowH > el.scrollTop + el.clientHeight) el.scrollTop = top + rowH - el.clientHeight;
  }, [page, view.height, rowH, stride]);

  const first = Math.max(0, Math.floor(view.top / stride) - OVERSCAN);
  const last = Math.min(pageCount - 1, Math.ceil((view.top + view.height) / stride) + OVERSCAN);

  return (
    <aside className={`flex ${column} shrink-0 flex-col bg-bg-base pt-3.5`} aria-label="Page thumbnails">
      <p className="t-mono-caps shrink-0 pb-3 text-center text-text-secondary">PAGES · {pageCount}</p>
      <div
        ref={list}
        onScroll={(e) => {
          const top = e.currentTarget.scrollTop;
          setView((v) => ({ ...v, top }));
        }}
        className="scrollbar-none min-h-0 flex-1 overflow-y-auto"
      >
        <div className="relative" style={{ height: pageCount * stride }}>
          {Array.from({ length: last - first + 1 }, (_, i) => first + i).map((index) => {
            const selected = index === page;
            return (
              <button
                key={index}
                type="button"
                aria-label={`Page ${index + 1}`}
                aria-current={selected ? "page" : undefined}
                onClick={() => goToPage(docId, index)}
                style={{ top: index * stride, height: rowH }}
                className={`absolute left-1/2 flex ${row} -translate-x-1/2 flex-col items-center gap-1.5 border p-1.5 transition-colors duration-150 ${
                  selected ? "border-border-signal bg-bg-signal-subtle" : "border-transparent hover:bg-bg-hover"
                }`}
              >
                <PaperThumb src={thumbs[index]} size={pageSizes[index]!} zoom={zoom} />
                <span className={`t-mono-caps ${selected ? "text-text-signal" : "text-text-secondary"}`}>
                  {String(index + 1).padStart(2, "0")}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </aside>
  );
}
