import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { FileX, FolderOpen } from "lucide-react";
import { Button } from "../../components/Button";
import { toEngineError } from "../../lib/engine";
import { fileName, formatBytes } from "../../lib/format";
import { IS_MAC } from "../../shell/platform";
import { LinkWindow } from "../../shell/LinkWindow";
import { useThemeSync } from "../../shell/theme";
import { TitleBar } from "../../shell/TitleBar";
import { revealFile } from "../../store/saveActions";
import { openInOffice, previewFile, type PreviewFile } from "./api";
import { ImagePreview } from "./ImagePreview";
import { Message } from "./Message";
import { PdfPreview } from "./PdfPreview";
import { SheetPreview } from "./SheetPreview";

// These bring large libraries along. Other files open faster without them.
const TextPreview = lazy(() => import("./TextPreview").then((m) => ({ default: m.TextPreview })));
const SlidesPreview = lazy(() => import("./SlidesPreview").then((m) => ({ default: m.SlidesPreview })));
const WordPreview = lazy(() => import("./WordPreview").then((m) => ({ default: m.WordPreview })));

/** Escape, or Ctrl/Cmd W: a preview goes away as quickly as it came. */
function useCloseKeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const close = e.key === "Escape" || ((IS_MAC ? e.metaKey : e.ctrlKey) && e.key.toLowerCase() === "w");
      // A window over the file closes first.
      if (!close || (e.key === "Escape" && document.querySelector("dialog[open]"))) return;
      e.preventDefault();
      getCurrentWindow().close().catch(() => {});
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

/** Code has no place in the app, and old Word and PowerPoint files can only be looked at. */
const canOpen = ({ kind, path }: PreviewFile) => kind !== "code" && !/\.(doc|ppt)$/i.test(path);

/** MECH Office Preview: one window, one file, no tools (ADR-014). */
export function PreviewApp() {
  useThemeSync();
  useCloseKeys();
  const [file, setFile] = useState<PreviewFile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [facts, setFacts] = useState("");
  const [openError, setOpenError] = useState<string | null>(null);
  const showFacts = useCallback((text: string) => setFacts(text), []);

  useEffect(() => {
    previewFile().then(setFile, (e) => setError(toEngineError(e).message));
  }, []);

  return (
    <div className="flex h-full flex-col gap-px bg-border-default">
      <TitleBar title={file ? fileName(file.path) : "MECH OFFICE"} />
      <div className="flex shrink-0 items-center gap-2 bg-bg-base py-1 pr-1.5 pl-3">
        <p className="t-mono-caps m-0 min-w-0 flex-1 truncate whitespace-pre text-text-secondary">
          {file && [facts, formatBytes(file.sizeBytes)].filter(Boolean).join("   ·   ")}
        </p>
        {file && (
          <Button variant="ghost" icon={FolderOpen} onClick={() => revealFile(file.path)}>
            Show in folder
          </Button>
        )}
        {file && canOpen(file) && (
          <Button onClick={() => openInOffice().catch((e) => setOpenError(String(e)))}>
            {file.kind === "pdf" || file.kind === "image" ? "Open in MECH Office" : "Edit"}
          </Button>
        )}
      </div>
      {openError && (
        <p role="alert" className="t-body-sm m-0 shrink-0 bg-bg-error-subtle px-3 py-2 text-text-primary">
          {openError}
        </p>
      )}
      <main className="flex min-h-0 flex-1 bg-bg-raised">
        {error && <Message icon={FileX} title="This file cannot be shown" text={error} error />}
        {file?.kind === "pdf" && <PdfPreview path={file.path} onFacts={showFacts} />}
        {file?.kind === "image" && <ImagePreview path={file.path} onFacts={showFacts} />}
        {file?.kind === "table" && <SheetPreview onFacts={showFacts} />}
        <Suspense fallback={null}>
          {file && (file.kind === "markdown" || file.kind === "code") && <TextPreview file={file} onFacts={showFacts} />}
          {file?.kind === "slides" && <SlidesPreview onFacts={showFacts} />}
          {file?.kind === "word" && <WordPreview onFacts={showFacts} />}
        </Suspense>
      </main>
      <LinkWindow />
    </div>
  );
}
