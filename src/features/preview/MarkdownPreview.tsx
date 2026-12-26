import { useEffect, useMemo, useRef, useState, type MouseEvent, type RefObject } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { wordsLabel } from "../../lib/words";
import { linkHint } from "../../lib/webAddress";
import { useUi } from "../../store/ui";
import { copyText } from "./copy";
import { pictureChip, readMarkdown } from "./markdown";
import "./document.css";

const decode = (text: string): string => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text; // a plain name with a % in it
  }
};

/** The path in the address of a picture: without %20 and what follows ? and #. */
export const pathOf = (address: string): string => decode(address.split(/[?#]/)[0]!);

/** Where a picture beside the file is on disk, or null. */
export type FindPicture = (address: string) => Promise<string | null>;

/** Fills in the pictures that lie beside the file. `known` saves asking again for each change of the text. */
function loadPictures(root: HTMLElement, find: FindPicture, known: Map<string, string>) {
  for (const image of root.querySelectorAll<HTMLImageElement>("img[data-address]")) {
    const address = pathOf(image.dataset.address!);
    const missing = () => pictureChip(image, `Not found: ${address}`);
    image.onerror = missing;
    const source = known.get(address);
    if (source) {
      image.src = source;
      continue;
    }
    find(address).then((path) => {
      if (!path) return missing();
      known.set(address, convertFileSrc(path));
      image.src = known.get(address)!;
    }, missing);
  }
}

type Props = {
  text: string;
  findPicture: FindPicture;
  onFacts?: (facts: string) => void;
  /** Beside the editor: no list of contents, and parts know their line. */
  beside?: boolean;
  scroller?: RefObject<HTMLDivElement | null>;
  onScroll?: () => void;
};

/** A formatted page with its headings beside it. */
export function MarkdownPreview({ text, findPicture, onFacts, beside = false, scroller, onScroll }: Props) {
  const doc = useMemo(() => readMarkdown(text, beside), [text, beside]);
  const page = useRef<HTMLElement>(null);
  const own = useRef<HTMLDivElement>(null);
  const frame = scroller ?? own;
  const aim = useRef<string | null>(null);
  const [here, setHere] = useState<string | null>(null);
  const known = useMemo(() => new Map<string, string>(), [findPicture]);
  const headings = beside ? [] : doc.headings.filter((h) => h.level <= 3 && h.text);
  const top = Math.min(...headings.map((h) => h.level));

  useEffect(() => {
    page.current!.replaceChildren(doc.content.cloneNode(true));
    loadPictures(page.current!, findPicture, known);
    onFacts?.(wordsLabel(doc.words));
  }, [doc, findPicture, known, onFacts]);
  useEffect(() => {
    if (!beside) frame.current!.focus({ preventScroll: true });
  }, [beside, frame]);

  const find = (id: string) => page.current!.querySelector(`[id="${CSS.escape(id)}"], [name="${CSS.escape(id)}"]`);
  const go = (id: string) => {
    aim.current = id;
    find(id)?.scrollIntoView({ block: "start" });
    setHere(id);
  };

  const follow = () => {
    onScroll?.();
    if (beside) return;
    // The last headings cannot scroll to the top. After a click, the chosen one stays marked.
    if (aim.current) {
      aim.current = null;
      return;
    }
    const limit = frame.current!.getBoundingClientRect().top + 80;
    const passed = headings.filter((h) => (find(h.id)?.getBoundingClientRect().top ?? Infinity) <= limit);
    setHere(passed.at(-1)?.id ?? null);
  };

  const onClick = (e: MouseEvent) => {
    const target = e.target as HTMLElement;
    const copy = target.closest(".md-copy");
    if (copy) {
      const code = copy.closest(".md-code")!.querySelector("pre")!.textContent ?? "";
      copyText(code, (done) => (copy.textContent = done ? "Copied" : "Copy"));
      return;
    }
    const link = target.closest("a");
    if (!link) return;
    // The page stays on its file. Web links ask before they open, the address of others is copied.
    e.preventDefault();
    const address = link.getAttribute("href") ?? "";
    if (address.startsWith("#")) go(decode(address.slice(1)));
    else if (address && !useUi.getState().askLink(address)) copyText(address, (done) => link.classList.toggle("md-copied", done));
  };

  return (
    <div className="flex min-h-0 min-w-0 flex-1 gap-px bg-border-default">
      {headings.length > 2 && (
        <nav aria-label="Contents" className="hidden w-60 shrink-0 flex-col gap-0.5 overflow-y-auto bg-bg-base p-3 min-[880px]:flex">
          <p className="t-mono-caps m-0 px-2 pb-2 text-text-secondary">CONTENTS</p>
          {headings.map((h) => (
            <button
              key={h.id}
              type="button"
              title={h.text}
              aria-current={h.id === here ? "location" : undefined}
              onClick={() => go(h.id)}
              className={`t-body-sm shrink-0 truncate py-1 pr-2 text-left hover:bg-bg-hover ${
                h.id === here ? "bg-bg-hover text-text-primary" : "text-text-secondary"
              }`}
              style={{ paddingLeft: 8 + (h.level - top) * 14 }}
            >
              {h.text}
            </button>
          ))}
        </nav>
      )}
      <div ref={frame} tabIndex={0} onScroll={follow} className="min-w-0 flex-1 overflow-auto bg-bg-raised focus-visible:outline-none">
        <article
          ref={page}
          className="md-page"
          onClick={onClick}
          onAuxClick={(e) => e.preventDefault()}
          onMouseOver={(e) => {
            const link = (e.target as HTMLElement).closest("a");
            const address = link?.getAttribute("href");
            if (link && address && !address.startsWith("#")) link.title = linkHint(address);
          }}
        />
      </div>
    </div>
  );
}
