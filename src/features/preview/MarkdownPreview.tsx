import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { previewPicture } from "./api";
import { copyText } from "./copy";
import { readMarkdown } from "./markdown";
import "./document.css";

const decode = (text: string): string => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text; // a plain name with a % in it
  }
};

/** Fills in the pictures that lie beside the file. */
function loadPictures(root: HTMLElement) {
  for (const image of root.querySelectorAll<HTMLImageElement>("img[data-address]")) {
    const address = decode(image.dataset.address!.split(/[?#]/)[0]!);
    const missing = () => {
      const chip = document.createElement("span");
      chip.className = "md-remote";
      chip.textContent = image.alt || address;
      chip.title = `Not found: ${address}`;
      image.replaceWith(chip);
    };
    image.onerror = missing;
    previewPicture(address).then((path) => (path ? (image.src = convertFileSrc(path)) : missing()), missing);
  }
}

/** A formatted page with its headings beside it. */
export function MarkdownPreview({ text, onFacts }: { text: string; onFacts: (facts: string) => void }) {
  const doc = useMemo(() => readMarkdown(text), [text]);
  const page = useRef<HTMLElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const aim = useRef<string | null>(null);
  const [here, setHere] = useState<string | null>(null);
  const headings = doc.headings.filter((h) => h.level <= 3 && h.text);
  const top = Math.min(...headings.map((h) => h.level));

  useEffect(() => {
    page.current!.replaceChildren(doc.content.cloneNode(true));
    loadPictures(page.current!);
    scroller.current!.focus({ preventScroll: true });
    const words = `${doc.words.toLocaleString("en-US")} ${doc.words === 1 ? "WORD" : "WORDS"}`;
    onFacts(`${words}   ·   ${Math.max(Math.round(doc.words / 220), 1)} MIN READ`);
  }, [doc, onFacts]);

  const find = (id: string) => page.current!.querySelector(`[id="${CSS.escape(id)}"], [name="${CSS.escape(id)}"]`);
  const go = (id: string) => {
    aim.current = id;
    find(id)?.scrollIntoView({ block: "start" });
    setHere(id);
  };

  const follow = () => {
    // The last headings cannot scroll to the top. After a click, the chosen one stays marked.
    if (aim.current) {
      aim.current = null;
      return;
    }
    const limit = scroller.current!.getBoundingClientRect().top + 80;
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
    // A preview stays on its file. Links inside it work, the address of others is copied.
    e.preventDefault();
    const address = link.getAttribute("href") ?? "";
    if (address.startsWith("#")) go(decode(address.slice(1)));
    else if (address) copyText(address, (done) => link.classList.toggle("md-copied", done));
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
      <div ref={scroller} tabIndex={0} onScroll={follow} className="min-w-0 flex-1 overflow-auto bg-bg-raised focus-visible:outline-none">
        <article
          ref={page}
          className="md-page"
          onClick={onClick}
          onAuxClick={(e) => e.preventDefault()}
          onMouseOver={(e) => {
            const link = (e.target as HTMLElement).closest("a");
            const address = link?.getAttribute("href");
            if (link && address && !address.startsWith("#")) link.title = `${address}\nClick to copy the address`;
          }}
        />
      </div>
    </div>
  );
}
