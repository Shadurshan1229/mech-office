import { Download } from "lucide-react";
import { Field } from "../../../../components/Field";
import { Segmented } from "../../../../components/Segmented";
import { SelectRow } from "../../../../components/Select";
import { pagePixels, pagesFrom } from "../../../../lib/images";
import type { OpenDocument } from "../../../../store/documents";
import { DPI_CHOICES, pageImagesOf, usePageImages, type PageImages } from "../../../../store/pageImages";
import { exportFolder, savePageImages } from "../../../../store/saveActions";
import { useSettings } from "../../../../store/settings";
import { DonePanel } from "../../done/DonePanel";
import { Canvas } from "../../workspace/Canvas";
import { ThumbColumn } from "../../workspace/ThumbColumn";
import { InspectorSection, ToolInspector } from "../Inspector";
import { JobAction, useDoneJob } from "../JobAction";
import { SaveToSection } from "../SaveToSection";

function PagesInspector({ doc }: { doc: OpenDocument }) {
  useSettings((s) => s.settings.saveLocation); // the folder depends on it
  const { docId, pageCount } = doc;
  const options = usePageImages((s) => pageImagesOf(s.docs, docId));
  const patch = (change: Partial<PageImages>) => usePageImages.getState().patch(docId, change);
  const { range, format, dpi, saveTo } = options;
  const parsed = pagesFrom(range ?? `1-${pageCount}`, pageCount);
  const pages = typeof parsed === "string" ? [] : parsed;
  const [width, height] = pagePixels(doc.pageSizes[doc.page]!, dpi);
  return (
    <ToolInspector
      title="PDF to images"
      hint="ONE IMAGE PER PAGE"
      footer={
        <JobAction
          docId={docId}
          tools={["pdf-to-images"]}
          icon={Download}
          label={`Save ${pages.length} ${pages.length === 1 ? "image" : "images"}`}
          note={`${format.toUpperCase()} · ${dpi} DPI`}
          disabled={pages.length === 0}
          onRun={() => void savePageImages(docId, pages, options)}
        />
      }
    >
      <InspectorSection label="PAGES">
        <Segmented
          label="Pages"
          value={range === null ? "all" : "range"}
          options={[
            { value: "all", label: "All pages" },
            { value: "range", label: "Choose" },
          ]}
          onChange={(v) => patch({ range: v === "all" ? null : (range ?? String(doc.page + 1)) })}
        />
        {range !== null && (
          <Field
            label="Pages to save"
            value={range}
            commit={(text) => {
              const result = pagesFrom(text, pageCount);
              if (typeof result === "string") return result;
              patch({ range: text.trim() });
            }}
          />
        )}
      </InspectorSection>
      <InspectorSection label="FORMAT">
        <Segmented
          label="Format"
          value={format}
          options={[
            { value: "png", label: "PNG" },
            { value: "jpg", label: "JPG" },
          ]}
          onChange={(v) => patch({ format: v })}
        />
        <p className="t-body-sm text-text-secondary">
          {format === "png" ? "PNG is sharpest for text and drawings." : "JPG makes smaller files, best for photos and scans."}
        </p>
        <SelectRow
          label="Resolution"
          value={dpi}
          options={DPI_CHOICES.map((value) => ({ value, label: `${value} DPI` }))}
          onChange={(value) => patch({ dpi: value })}
        />
        <p className="t-mono-caps text-text-secondary">
          PAGE {doc.page + 1} = {width} × {height} PX
        </p>
      </InspectorSection>
      <SaveToSection
        value={saveTo}
        folder={exportFolder(doc, saveTo, pages.length)}
        needed={["{page}", "{index}"]}
        onChange={(value) => patch({ saveTo: value })}
      />
    </ToolInspector>
  );
}

/** PDF to images. Not in Figma: built from the Compress layout and the Extract images inspector. */
export function PagesToImagesTool({ doc }: { doc: OpenDocument }) {
  const done = useDoneJob(doc.docId, ["pdf-to-images"]);
  return (
    <>
      <ThumbColumn doc={doc} />
      <Canvas doc={doc} />
      {done ? <DonePanel job={done} /> : <PagesInspector doc={doc} />}
    </>
  );
}
