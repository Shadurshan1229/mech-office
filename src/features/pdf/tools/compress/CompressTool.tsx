import { useCallback, useEffect, useState } from "react";
import { closePdf, openPdf, previewCompressed, renderPage } from "../../../../lib/engine";
import { defaultOptions, presetOf, type CompressOptions } from "../../../../lib/compress";
import { useCompress } from "../../../../store/compress";
import type { OpenDocument } from "../../../../store/documents";
import { useSettings } from "../../../../store/settings";
import { DonePanel } from "../../done/DonePanel";
import { Canvas } from "../../workspace/Canvas";
import { ThumbColumn } from "../../workspace/ThumbColumn";
import { useDoneJob } from "../JobAction";
import { CompressInspector } from "./CompressInspector";

/** True while Space is down. Keyboard users keep Space for the control that has focus. */
function useSpaceHeld(): boolean {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target instanceof Element ? e.target : null;
      if (target?.matches("input, select, button:focus-visible")) return;
      e.preventDefault(); // no scrolling, and no second click on the last button
      setHeld(true);
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.code === "Space") setHeld(false);
    };
    const release = () => setHeld(false);
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
      window.removeEventListener("blur", release);
    };
  }, []);
  return held;
}

/** Opens the finished file for viewing only: no tab and no thumbnails. Null until it is ready. */
function useResultFile(path: string | undefined): string | null {
  const [docId, setDocId] = useState<string | null>(null);
  useEffect(() => {
    if (!path) return;
    let current = true;
    let opened: string | null = null;
    const close = (id: string) => void closePdf(id).catch(() => {});
    openPdf(path)
      .then((pdf) => {
        if (!current) return close(pdf.docId);
        opened = pdf.docId;
        setDocId(pdf.docId);
      })
      .catch(() => {
        /* the preview stays */
      });
    return () => {
      current = false;
      setDocId(null);
      if (opened) close(opened);
    };
  }, [path]);
  return docId;
}

function previewLabel(options: CompressOptions): string {
  const { dpi, quality, grayscale } = options;
  const images =
    quality === null ? "IMAGES UNCHANGED" : dpi === null ? `IMAGES AT JPEG ${quality}` : `IMAGES AT ${dpi} DPI`;
  return `PREVIEW · ${presetOf(options)?.name ?? "CUSTOM"} · ${images}${grayscale ? " · GRAYSCALE" : ""}`;
}

/** ORIGINAL | COMPRESSED. A click stays, Space switches while it is held. */
function VersionSwitch({ original, onChange }: { original: boolean; onChange: (original: boolean) => void }) {
  const item = (label: string, value: boolean) => (
    <button
      type="button"
      aria-pressed={original === value}
      onClick={() => onChange(value)}
      className={`t-mono-caps text-text-inverse ${original === value ? "" : "opacity-65"}`}
    >
      {label}
    </button>
  );
  return (
    <span className="flex shrink-0 items-center gap-2 bg-bg-inverse px-2 py-1">
      {item("ORIGINAL", true)}
      <span aria-hidden className="t-mono-caps text-text-inverse opacity-65">
        |
      </span>
      {item("COMPRESSED", false)}
      {/* Makes room for the zoom buttons in a narrow window. */}
      <span className="t-mono-caps text-text-inverse opacity-65 max-[1160px]:hidden">HOLD SPACE</span>
    </span>
  );
}

/** Compress (Figma 129:933): the pages as they will look, and the inspector. */
export function CompressTool({ doc }: { doc: OpenDocument }) {
  const { docId } = doc;
  const stored = useCompress((s) => s.options[docId]);
  const startPreset = useSettings((s) => s.settings.compressPreset);
  const [fallback] = useState(() => defaultOptions(startPreset));
  const options = stored ?? fallback;

  const done = useDoneJob(docId, ["compress"]);
  const result = useResultFile(done?.outputPaths[0]);

  const [pinned, setPinned] = useState(false);
  const held = useSpaceHeld();
  const original = held ? !pinned : pinned;

  // Cleanup options do not change how a page looks.
  const { dpi, quality, grayscale } = options;
  const compressed = useCallback(
    (index: number, scale: number) =>
      result
        ? renderPage(result, index, scale)
        : previewCompressed(docId, index, scale, { dpi, quality, grayscale, stripMetadata: true, removeUnused: true }),
    [docId, result, dpi, quality, grayscale],
  );
  const unchanged = quality === null && !grayscale;

  return (
    <>
      <ThumbColumn doc={doc} />
      <Canvas
        doc={doc}
        over={unchanged && !result ? null : compressed}
        showOver={!original}
        left={
          <>
            <span className="t-mono-caps min-w-0 truncate text-text-secondary">
              {result ? "SHOWING · COMPRESSED RESULT" : previewLabel(options)}
            </span>
            <VersionSwitch original={original} onChange={setPinned} />
          </>
        }
      />
      {done ? <DonePanel job={done} /> : <CompressInspector doc={doc} options={options} />}
    </>
  );
}
