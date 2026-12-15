import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useDocuments, type OpenDocument } from "../../../store/documents";
import { PaperThumb } from "./PaperThumb";

/** Every row has the same height, whatever the page's shape. */
const ROW_H = 158;
const STRIDE = ROW_H + 6;
const OVERSCAN = 3;
const NO_THUMBS: string[] = [];

/** Page thumbnails. Only rows near the viewport are mounted, so long documents stay light. */
export function ThumbColumn({ doc }: { doc: OpenDocument }) {
  const { docId, page, pageCount, pageSizes } = doc;
  const thumbs = useDocuments((s) => s.thumbs[docId]) ?? NO_THUMBS;
  const goToPage = useDocuments((s) => s.goToPage);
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
    const top = page * STRIDE;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + ROW_H > el.scrollTop + el.clientHeight) el.scrollTop = top + ROW_H - el.clientHeight;
  }, [page, view.height]);

  const first = Math.max(0, Math.floor(view.top / STRIDE) - OVERSCAN);
  const last = Math.min(pageCount - 1, Math.ceil((view.top + view.height) / STRIDE) + OVERSCAN);

  return (
    <aside className="flex w-35 shrink-0 flex-col bg-bg-base pt-3.5" aria-label="Page thumbnails">
      <p className="t-mono-caps shrink-0 pb-3 text-center text-text-secondary">PAGES · {pageCount}</p>
      <div
        ref={list}
        onScroll={(e) => {
          const top = e.currentTarget.scrollTop;
          setView((v) => ({ ...v, top }));
        }}
        className="scrollbar-none min-h-0 flex-1 overflow-y-auto"
      >
        <div className="relative" style={{ height: pageCount * STRIDE }}>
          {Array.from({ length: last - first + 1 }, (_, i) => first + i).map((index) => {
            const selected = index === page;
            return (
              <button
                key={index}
                type="button"
                aria-label={`Page ${index + 1}`}
                aria-current={selected ? "page" : undefined}
                onClick={() => goToPage(docId, index)}
                style={{ top: index * STRIDE, height: ROW_H }}
                className={`absolute left-1/2 flex w-27.5 -translate-x-1/2 flex-col items-center gap-1.5 border p-1.5 transition-colors duration-150 ${
                  selected ? "border-border-signal bg-bg-signal-subtle" : "border-transparent hover:bg-bg-hover"
                }`}
              >
                <PaperThumb src={thumbs[index]} size={pageSizes[index]!} />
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
