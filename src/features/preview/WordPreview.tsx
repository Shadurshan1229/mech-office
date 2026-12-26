import { useEffect, useRef, useState, type MouseEvent } from "react";
import { FileX } from "lucide-react";
import { toEngineError } from "../../lib/engine";
import { linkHint } from "../../lib/webAddress";
import { wordsLabel } from "../../lib/words";
import { useUi } from "../../store/ui";
import { previewWord } from "./api";
import { copyText } from "./copy";
import { Message } from "./Message";
import { drawWord } from "./wordFile";

const DAMAGED = { code: "word_damaged", message: "This document is damaged, or made in a way that cannot be shown." };
/** The library places tabs half a second after drawing, and measures them at full size. */
const TABS_READY = 600;
const PADDING = 40;

/** The link under the mouse. The pages are in a shadow root, where `target` only names their frame. */
const linkAt = (e: MouseEvent): HTMLAnchorElement | undefined =>
  e.nativeEvent.composedPath().find((t): t is HTMLAnchorElement => t instanceof HTMLAnchorElement);

/** A Word document as pages. Drawn here from the file, without Word. */
export function WordPreview({ onFacts }: { onFacts: (facts: string) => void }) {
  const scroller = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const stop = new AbortController();
    const frame = scroller.current!;
    // Each run draws into its own element: React runs effects twice during development.
    const host = document.createElement("div");
    stage.current!.replaceChildren(host);
    const root = host.attachShadow({ mode: "open" });

    /** Wide pages become smaller, so that nobody has to scroll sideways to read. */
    const fit = () => {
      const room = frame.clientWidth - PADDING;
      const pages = [...root.querySelectorAll<HTMLElement>("section")];
      const widths = pages.map((page) => page.offsetWidth);
      pages.forEach((page, i) => (page.style.zoom = String(Math.min(1, room / widths[i]!))));
    };
    const watch = new ResizeObserver(fit);
    let timer = 0;

    previewWord()
      .then((bytes) => drawWord(bytes, root, stop.signal).catch(() => Promise.reject(DAMAGED)))
      .then(
        ({ words, hasTabs }) => {
          if (stop.signal.aborted) return;
          onFacts(wordsLabel(words));
          timer = window.setTimeout(() => watch.observe(frame), hasTabs ? TABS_READY : 0);
          frame.focus({ preventScroll: true });
        },
        (e) => {
          if (!stop.signal.aborted) setError(toEngineError(e).message);
        },
      );
    return () => {
      stop.abort();
      window.clearTimeout(timer);
      watch.disconnect();
    };
  }, [onFacts]);

  const onClick = (e: MouseEvent) => {
    const link = linkAt(e);
    if (!link) return;
    // The page stays on its file. Web links ask before they open, the address of others is copied.
    e.preventDefault();
    const address = link.getAttribute("href") ?? "";
    if (address.startsWith("#")) {
      const root = link.getRootNode() as ShadowRoot;
      root.getElementById(decodeURIComponent(address.slice(1)))?.scrollIntoView({ block: "start" });
    } else if (address && !useUi.getState().askLink(address)) copyText(address, (done) => link.toggleAttribute("data-copied", done));
  };

  if (error) return <Message icon={FileX} title="This document cannot be shown" text={error} error />;
  return (
    <div
      ref={scroller}
      tabIndex={0}
      aria-label="Document"
      onClick={onClick}
      onAuxClick={(e) => e.preventDefault()}
      onMouseOver={(e) => {
        const link = linkAt(e);
        const address = link?.getAttribute("href");
        if (link && address && !address.startsWith("#")) link.title = linkHint(address);
      }}
      className="min-h-0 min-w-0 flex-1 overflow-auto bg-bg-raised p-5 focus-visible:outline-none"
    >
      <div ref={stage} />
    </div>
  );
}
