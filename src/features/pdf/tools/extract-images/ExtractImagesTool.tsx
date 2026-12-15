import { useEffect, useRef, type ReactNode } from "react";
import { Download } from "lucide-react";
import { Button } from "../../../../components/Button";
import { Checkbox, CheckSquare } from "../../../../components/Checkbox";
import { Segmented } from "../../../../components/Segmented";
import { formatBytes, pagesLabel } from "../../../../lib/format";
import { filterImages, MIN_SIDE_PX, type Filtered, type ImageFormat, type ImageInfo } from "../../../../lib/images";
import type { OpenDocument } from "../../../../store/documents";
import { useExtractImages, type Extraction } from "../../../../store/extractImages";
import { exportFolder, saveImages } from "../../../../store/saveActions";
import { useSettings } from "../../../../store/settings";
import { DonePanel } from "../../done/DonePanel";
import { InspectorSection, ToolInspector } from "../Inspector";
import { JobAction, useDoneJob } from "../JobAction";
import { SaveToSection } from "../SaveToSection";

const FORMATS: { value: ImageFormat; label: string }[] = [
  { value: "original", label: "Original" },
  { value: "png", label: "PNG" },
  { value: "jpg", label: "JPG" },
];
const FORMAT_HINT: Record<ImageFormat, string> = {
  original: "Original keeps each image exactly as embedded. No re-encoding.",
  png: "PNG keeps every pixel and transparency. Photos get larger files.",
  jpg: "JPG is small and opens anywhere. Transparent areas turn white.",
};
const imagesLabel = (n: number) => `${n} ${n === 1 ? "IMAGE" : "IMAGES"}`;

function ImageCard({
  image,
  preview,
  selected,
  onVisible,
  onToggle,
}: {
  image: ImageInfo;
  /** Undefined while loading, null if the image cannot be read. */
  preview: string | null | undefined;
  selected: boolean;
  onVisible: () => void;
  onToggle: () => void;
}) {
  const card = useRef<HTMLButtonElement>(null);
  const missing = preview === undefined;
  useEffect(() => {
    if (!missing) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) onVisible();
      },
      { rootMargin: "200px" },
    );
    observer.observe(card.current!);
    return () => observer.disconnect();
  }, [missing, onVisible]);
  const broken = preview === null;
  return (
    <button
      ref={card}
      type="button"
      role="checkbox"
      aria-checked={selected}
      aria-label={`Image on page ${image.page}, ${image.widthPx} by ${image.heightPx} pixels`}
      disabled={broken}
      onClick={onToggle}
      className={`flex h-43 flex-col border bg-bg-base text-left transition-colors duration-150 ${
        selected ? "border-border-signal" : "border-border-default hover:bg-bg-hover"
      }`}
    >
      <span className="relative flex min-h-0 w-full flex-1 items-center justify-center bg-bg-panel">
        {preview && <img src={preview} alt="" draggable={false} className="size-full object-contain" />}
        {broken && <span className="t-body-sm text-text-secondary">Cannot be read</span>}
        <span className="absolute top-2.5 left-2.5">
          <CheckSquare checked={selected} />
        </span>
      </span>
      <span className="t-mono-caps flex h-7.5 w-full shrink-0 items-center gap-2 px-2.5">
        <span className={selected ? "text-text-signal" : "text-text-secondary"}>P{image.page}</span>
        <span className="t-mono-sm whitespace-nowrap text-text-primary">
          {image.widthPx} × {image.heightPx}
        </span>
        <span className="min-w-0 flex-1 truncate text-right text-text-secondary">
          {image.format.toUpperCase()} · {formatBytes(image.bytes)}
        </span>
      </span>
    </button>
  );
}

function Message({ children }: { children: ReactNode }) {
  return <p className="t-body-sm m-auto max-w-100 px-6 text-center text-text-secondary">{children}</p>;
}

function ImageGrid({ docId, entry, filtered }: { docId: string; entry: Extraction; filtered: Filtered }) {
  const { patch, preview } = useExtractImages.getState();
  const { images, previews, off } = entry;
  const { shown, small, duplicates, backgrounds } = filtered;
  const selected = shown.filter((i) => !off.has(i.id)).length;
  const hidden = [
    duplicates > 0 && `${duplicates} HIDDEN AS DUPLICATES`,
    small > 0 && `${small} UNDER ${MIN_SIDE_PX} PX`,
    backgrounds > 0 && `${backgrounds} PAGE ${backgrounds === 1 ? "BACKGROUND" : "BACKGROUNDS"}`,
  ].filter(Boolean);
  const toggle = (id: number) => {
    const next = new Set(off);
    if (!next.delete(id)) next.add(id);
    patch(docId, { off: next });
  };
  const unreadable = images.filter((i) => previews[i.id] === null).map((i) => i.id);
  return (
    <>
      <div className="flex h-15 shrink-0 items-center gap-3 px-6">
        <p className="t-mono-caps min-w-0 flex-1 truncate text-text-secondary">
          {[`${images.length} FOUND`, `${selected} SELECTED`, ...hidden].join(" · ")}
        </p>
        <Button variant="ghost" disabled={shown.length === 0} onClick={() => patch(docId, { off: new Set(unreadable) })}>
          Select all
        </Button>
        <Button variant="ghost" disabled={selected === 0} onClick={() => patch(docId, { off: new Set(images.map((i) => i.id)) })}>
          Clear
        </Button>
      </div>
      {shown.length === 0 ? (
        <Message>
          {images.length === 0
            ? "This PDF has no embedded images. Drawings and text are not images; use PDF to images to save whole pages."
            : "The filters on the right hide every image in this PDF."}
        </Message>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-[repeat(auto-fill,minmax(calc(var(--spacing)*58),1fr))] content-start gap-3.5 overflow-y-auto px-6 pt-1.5 pb-6">
          {shown.map((image) => (
            <ImageCard
              key={image.id}
              image={image}
              preview={previews[image.id]}
              selected={!off.has(image.id)}
              onVisible={() => preview(docId, image.id)}
              onToggle={() => toggle(image.id)}
            />
          ))}
        </div>
      )}
    </>
  );
}

function ExtractInspector({ doc, entry, filtered }: { doc: OpenDocument; entry: Extraction; filtered: Filtered }) {
  useSettings((s) => s.settings.saveLocation); // the folder depends on it
  const { docId } = doc;
  const { filter, format, saveTo, images, off } = entry;
  const patch = (change: Partial<Extraction>) => useExtractImages.getState().patch(docId, change);
  const setFilter = (change: Partial<Extraction["filter"]>) => patch({ filter: { ...filter, ...change } });
  const chosen = filtered.shown.filter((i) => !off.has(i.id));
  // Raw pixels have no file format of their own: they become PNG, at a size not known yet.
  const raw = chosen.filter((i) => i.format === "png").length;
  const size = formatBytes(chosen.reduce((sum, i) => sum + i.bytes, 0));
  return (
    <ToolInspector
      title="Extract images"
      hint={`${imagesLabel(images.length)} IN ${pagesLabel(doc.pageCount)}`}
      footer={
        <JobAction
          docId={docId}
          tools={["extract-images"]}
          icon={Download}
          label={`Export ${chosen.length} ${chosen.length === 1 ? "image" : "images"}`}
          note={format === "original" ? `${raw === 0 ? `≈ ${size}` : imagesLabel(chosen.length)} · ORIGINAL FORMAT` : `${imagesLabel(chosen.length)} AS ${format.toUpperCase()}`}
          disabled={chosen.length === 0}
          onRun={() => void saveImages(docId, chosen, format, saveTo)}
        />
      }
    >
      <InspectorSection label="FORMAT">
        <Segmented label="Format" value={format} options={FORMATS} onChange={(value) => patch({ format: value })} />
        <p className="t-body-sm text-text-secondary">{FORMAT_HINT[format]}</p>
        {format === "original" && raw > 0 && (
          <p className="t-body-sm text-text-secondary">
            {raw === chosen.length ? "These images are" : `${raw} of these are`} stored as plain pixels, so they are saved as PNG without any loss.
          </p>
        )}
      </InspectorSection>
      <InspectorSection label="FILTER">
        <Checkbox label={`Skip images under ${MIN_SIDE_PX} px`} checked={filter.skipSmall} onChange={(skipSmall) => setFilter({ skipSmall })} />
        <Checkbox label="Skip duplicates" checked={filter.skipDuplicates} onChange={(skipDuplicates) => setFilter({ skipDuplicates })} />
        <Checkbox
          label="Include page backgrounds"
          checked={filter.includeBackgrounds}
          onChange={(includeBackgrounds) => setFilter({ includeBackgrounds })}
        />
      </InspectorSection>
      <SaveToSection
        value={saveTo}
        folder={exportFolder(doc, saveTo, chosen.length)}
        needed={["{index}"]}
        onChange={(value) => patch({ saveTo: value })}
      />
    </ToolInspector>
  );
}

/** Extract images (Figma 130:1369): a card per embedded image, and the inspector. */
export function ExtractImagesTool({ doc }: { doc: OpenDocument }) {
  const { docId } = doc;
  const entry = useExtractImages((s) => s.docs[docId]);
  const done = useDoneJob(docId, ["extract-images"]);
  useEffect(() => void useExtractImages.getState().load(docId), [docId]);

  const ready = entry && !("error" in entry) ? entry : null;
  const filtered = ready && filterImages(ready.images, ready.filter);
  return (
    <>
      <section className="flex min-w-0 flex-1 flex-col bg-bg-raised" aria-label="Images">
        {ready && filtered && <ImageGrid docId={docId} entry={ready} filtered={filtered} />}
        {!entry && <p className="t-mono-caps m-auto text-text-secondary">LOOKING FOR IMAGES</p>}
        {entry && "error" in entry && <Message>{entry.error}</Message>}
      </section>
      {done ? (
        <DonePanel job={done} />
      ) : ready && filtered ? (
        <ExtractInspector doc={doc} entry={ready} filtered={filtered} />
      ) : (
        <ToolInspector title="Extract images" hint="RUNS LOCALLY · NO UPLOAD" footer={null}>
          {null}
        </ToolInspector>
      )}
    </>
  );
}
