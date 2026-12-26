import { useEffect, useRef, useState } from "react";
import { PptxViewer, type ZipParseLimits } from "@aiden0z/pptx-renderer";
import { ChevronDown, ChevronUp, FileX } from "lucide-react";
import { Icon } from "../../components/Icon";
import { toEngineError } from "../../lib/engine";
import { useUi } from "../../store/ui";
import { previewSlides } from "./api";
import { Message } from "./Message";
import "./document.css";

const MB = 1024 * 1024;
/** A small file can unpack to a huge one. Videos are large, but stay packed until they are needed. */
const LIMITS: ZipParseLimits = {
  maxEntries: 10_000,
  maxEntryUncompressedBytes: 300 * MB,
  maxTotalUncompressedBytes: 800 * MB,
  maxMediaBytes: 700 * MB,
  maxConcurrency: 8,
};
const DAMAGED = { code: "slides_damaged", message: "This presentation is damaged, or made in a way that cannot be shown." };

/** Shapes with a link open it this way. */
window.open = (address) => {
  useUi.getState().askLink(String(address ?? ""));
  return null;
};

const STEP: Record<string, number> = { PageDown: 1, ArrowRight: 1, PageUp: -1, ArrowLeft: -1 };

async function openSlides(root: HTMLElement, scroller: HTMLElement, signal: AbortSignal, onSlideChange: (slide: number) => void) {
  const bytes = await previewSlides();
  signal.throwIfAborted();
  const options = {
    zipLimits: LIMITS,
    lazyMedia: true,
    lazySlides: true,
    externalMedia: "block",
    pdfjs: false,
    scrollContainer: scroller,
    listOptions: { windowed: true, initialSlides: 3, batchSize: 3 },
    signal,
    onSlideChange,
  } as const;
  return PptxViewer.open(bytes, root, options).catch(() => Promise.reject(DAMAGED));
}

/** PowerPoint slides below each other. Drawn here from the file, without PowerPoint. */
export function SlidesPreview({ onFacts }: { onFacts: (facts: string) => void }) {
  const scroller = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const viewer = useRef<PptxViewer | null>(null);
  const [at, setAt] = useState(0);
  const [count, setCount] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const stop = new AbortController();
    // Each run draws into its own element: React runs effects twice during development.
    const root = document.createElement("div");
    stage.current!.replaceChildren(root);
    openSlides(root, scroller.current!, stop.signal, setAt).then(
      (opened) => {
        if (stop.signal.aborted) return opened.destroy();
        viewer.current = opened;
        setCount(opened.slideCount);
        onFacts(`${opened.slideCount} ${opened.slideCount === 1 ? "SLIDE" : "SLIDES"}`);
        scroller.current!.focus({ preventScroll: true });
      },
      (e) => {
        if (!stop.signal.aborted) setError(toEngineError(e).message);
      },
    );
    return () => {
      stop.abort();
      viewer.current?.destroy();
      viewer.current = null;
    };
  }, [onFacts]);

  const go = (to: number) =>
    void viewer.current?.goToSlide(Math.min(Math.max(to, 0), count - 1), { behavior: "instant", block: "start" });

  const step = (label: string, icon: typeof ChevronUp, to: number) => (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={to < 0 || to >= count}
      onClick={() => go(to)}
      className="flex size-8 items-center justify-center text-icon-default hover:bg-bg-hover disabled:opacity-40"
    >
      <Icon icon={icon} />
    </button>
  );

  if (error) return <Message icon={FileX} title="This presentation cannot be shown" text={error} error />;
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-px bg-border-default">
      {count > 0 && (
        <div className="flex shrink-0 items-center justify-end gap-1 bg-bg-base px-3 py-1">
          {step("Previous slide", ChevronUp, at - 1)}
          <span className="t-mono-sm min-w-16 text-center text-text-primary">
            {at + 1} / {count}
          </span>
          {step("Next slide", ChevronDown, at + 1)}
        </div>
      )}
      <div
        ref={scroller}
        tabIndex={0}
        aria-label="Slides"
        onClickCapture={(e) => {
          // The preview stays on its file. Web links ask before they open.
          const link = (e.target as HTMLElement).closest("a");
          if (!link) return;
          e.preventDefault();
          useUi.getState().askLink(link.getAttribute("href") ?? "");
        }}
        onKeyDown={(e) => {
          const move = STEP[e.key];
          if (move) go(at + move);
          else if (e.key === "Home") go(0);
          else if (e.key === "End") go(count - 1);
          else return;
          e.preventDefault();
        }}
        className="slides min-h-0 flex-1 overflow-x-hidden overflow-y-scroll bg-bg-raised p-5 focus-visible:outline-none"
      >
        {/* Wider than this, a slide would not fit the height of a normal window any more. */}
        <div ref={stage} className="mx-auto max-w-320" />
      </div>
    </div>
  );
}
