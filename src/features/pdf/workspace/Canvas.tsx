import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut, type LucideIcon } from "lucide-react";
import { Icon } from "../../../components/Icon";
import { renderPage } from "../../../lib/engine";
import { MAX_ZOOM, MIN_ZOOM, stepZoom, zoomLabel } from "../../../lib/zoom";
import { useDocuments, type OpenDocument } from "../../../store/documents";
import {
  anchorAt,
  anchorTop,
  CANVAS_PAD,
  layoutPages,
  pageAt,
  PX_PER_PT,
  startingZoom,
  type Anchor,
  type CanvasLayout,
} from "./layout";
import { LinkLayer } from "./LinkLayer";
import { PageView, type RenderPage } from "./PageView";

/** Scroll position per open document, so switching tabs comes back to the same spot. */
const savedPositions = new Map<string, Anchor>();
const NO_THUMBS: string[] = [];

function BarButton({ icon, label, ...rest }: { icon: LucideIcon; label: string; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className="flex size-6 items-center justify-center text-icon-default transition-colors duration-150 hover:bg-bg-hover disabled:text-icon-muted disabled:hover:bg-transparent"
      {...rest}
    >
      <Icon icon={icon} />
    </button>
  );
}

/** Zoom and page navigation above the pages (Figma 129:1139). */
function CanvasBar({ doc, zoom, left }: { doc: OpenDocument; zoom: number; left: ReactNode }) {
  const setZoom = useDocuments((s) => s.setZoom);
  const goToPage = useDocuments((s) => s.goToPage);
  const { docId, page, pageCount } = doc;
  return (
    <div className="flex w-full shrink-0 items-center gap-1 px-4 py-1.5">
      <div className="flex min-w-0 flex-1 items-center gap-3">{left}</div>
      <BarButton icon={ZoomOut} label="Zoom out" disabled={zoom <= MIN_ZOOM} onClick={() => setZoom(docId, stepZoom(zoom, -1))} />
      <button
        type="button"
        title="Reset to 100%"
        onClick={() => setZoom(docId, 1)}
        className="t-mono-sm h-6 min-w-10 text-center text-text-secondary hover:bg-bg-hover"
      >
        {zoomLabel(zoom)}
      </button>
      <BarButton icon={ZoomIn} label="Zoom in" disabled={zoom >= MAX_ZOOM} onClick={() => setZoom(docId, stepZoom(zoom, 1))} />
      <span className="mx-1 h-4 w-px bg-border-default" aria-hidden />
      <BarButton icon={ChevronLeft} label="Previous page" disabled={page === 0} onClick={() => goToPage(docId, page - 1)} />
      <span className="t-mono-sm min-w-12 text-center text-text-secondary">
        {page + 1} / {pageCount}
      </span>
      <BarButton icon={ChevronRight} label="Next page" disabled={page >= pageCount - 1} onClick={() => goToPage(docId, page + 1)} />
    </div>
  );
}

/** Continuous page canvas. Only pages near the viewport are mounted. Keyed by docId in Workspace. */
export function Canvas({
  doc,
  over = null,
  showOver = false,
  overlay,
  links = false,
  left,
}: {
  doc: OpenDocument;
  /** Draws another version of the pages, shown on top while `showOver` is set. */
  over?: RenderPage | null;
  showOver?: boolean;
  /** What a tool puts on top of a page. `px` is CSS pixels per PDF point. */
  overlay?: (page: number, px: number) => ReactNode;
  /** Links on the pages can be clicked. Not in tools, where a click has another meaning. */
  links?: boolean;
  /** Left side of the bar above the pages. */
  left?: ReactNode;
}) {
  const { docId, pageSizes } = doc;
  const zoom = doc.zoom ?? 1;
  const setZoom = useDocuments((s) => s.setZoom);
  const setPage = useDocuments((s) => s.setPage);
  const jump = useDocuments((s) => s.jump);
  const thumbs = useDocuments((s) => s.thumbs[docId]) ?? NO_THUMBS;

  const render = useCallback((index: number, scale: number) => renderPage(docId, index, scale), [docId]);

  const linkLayer = useCallback((index: number) => <LinkLayer docId={docId} index={index} />, [docId]);

  const scroller = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, width: 0, height: 0, dpr: window.devicePixelRatio });
  const layout = useMemo(() => layoutPages(pageSizes, zoom), [pageSizes, zoom]);

  /** Last known scroll, kept because the browser clamps scrollTop as soon as content shrinks. */
  const position = useRef({ top: 0, centerX: 0.5 });
  /** Scroll set by code: the resulting event must not change the page the user picked. */
  const ownScroll = useRef<number | null>(null);
  const lastLayout = useRef<CanvasLayout | null>(null);
  const seenJump = useRef(jump?.nonce ?? 0);

  const scrollTo = useCallback((top: number) => {
    const el = scroller.current;
    if (!el) return;
    el.scrollTop = top;
    ownScroll.current = el.scrollTop;
    position.current.top = el.scrollTop;
    setView((v) => ({ ...v, top: el.scrollTop }));
  }, []);

  // First mount: measure, pick a zoom that fits, and return to where this document was.
  useLayoutEffect(() => {
    const el = scroller.current!;
    const measure = () =>
      setView((v) => ({ ...v, width: el.clientWidth, height: el.clientHeight, dpr: window.devicePixelRatio }));
    measure();
    if (doc.zoom === null) setZoom(docId, startingZoom(pageSizes, el.clientWidth));
    const saved = savedPositions.get(docId);
    if (saved) scrollTo(anchorTop(layout, saved));
    el.focus({ preventScroll: true });
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    window.addEventListener("resize", measure); // also fires when moving to a screen with another pixel ratio
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
      if (!useDocuments.getState().docs.some((d) => d.docId === docId)) savedPositions.delete(docId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per document
  }, []);

  // Zoom: keep the spot a third of the way down the viewport where it was.
  useLayoutEffect(() => {
    const before = lastLayout.current;
    lastLayout.current = layout;
    const el = scroller.current!;
    if (!before || before === layout) return;
    const offset = el.clientHeight / 3;
    const { top, centerX } = position.current;
    scrollTo(top <= CANVAS_PAD ? top : anchorTop(layout, anchorAt(before, top + offset)) - offset);
    el.scrollLeft = centerX * el.scrollWidth - el.clientWidth / 2;
  }, [layout, scrollTo]);

  useEffect(() => {
    if (!jump || jump.nonce === seenJump.current) return;
    seenJump.current = jump.nonce;
    if (jump.docId === docId) scrollTo(layout.pages[jump.page]!.top - CANVAS_PAD);
  }, [jump, docId, layout, scrollTo]);

  // Ctrl + wheel zooms. Needs a non-passive listener to stop the page from scrolling too.
  useEffect(() => {
    const el = scroller.current!;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const current = useDocuments.getState().docs.find((d) => d.docId === docId)?.zoom ?? 1;
      setZoom(docId, current * Math.exp(-e.deltaY * 0.0015));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [docId, setZoom]);

  const onScroll = () => {
    const el = scroller.current!;
    const top = el.scrollTop;
    position.current = { top, centerX: (el.scrollLeft + el.clientWidth / 2) / Math.max(el.scrollWidth, 1) };
    savedPositions.set(docId, anchorAt(layout, top));
    setView((v) => (v.top === top ? v : { ...v, top }));
    const own = ownScroll.current;
    ownScroll.current = null;
    if (own === null || Math.abs(own - top) > 1) setPage(docId, pageAt(layout, top + el.clientHeight / 3));
  };

  // Keep one screen of pages ready above and below.
  const first = pageAt(layout, view.top - view.height);
  const last = pageAt(layout, view.top + view.height * 2);
  const scale = Math.round(zoom * PX_PER_PT * view.dpr * 1000) / 1000;

  return (
    <section className="flex min-w-0 flex-1 flex-col bg-bg-raised" aria-label="Pages">
      <CanvasBar doc={doc} zoom={zoom} left={left} />
      <div ref={scroller} tabIndex={0} onScroll={onScroll} className="min-h-0 flex-1 overflow-auto focus-visible:outline-none">
        {/* Not the measured width: it is rounded, and half a pixel too much brings up a scrollbar. */}
        <div className="relative min-w-full" style={{ height: layout.height, width: layout.width }}>
          {view.height > 0 &&
            doc.zoom !== null &&
            layout.pages.slice(first, last + 1).map((box, i) => (
              <PageView
                key={first + i}
                render={render}
                over={over}
                showOver={showOver}
                index={first + i}
                {...box}
                scale={scale}
                thumb={thumbs[first + i]}
                overlay={overlay ?? (links ? linkLayer : undefined)}
                px={zoom * PX_PER_PT}
              />
            ))}
        </div>
      </div>
    </section>
  );
}
