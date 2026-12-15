import { useEffect } from "react";
import { ArrowRight, Shrink } from "lucide-react";
import { ChangeBadge } from "../../../../components/ChangeBadge";
import { Checkbox } from "../../../../components/Checkbox";
import { Icon } from "../../../../components/Icon";
import { SelectRow } from "../../../../components/Select";
import {
  DPI_CHOICES,
  PRESETS,
  presetOf,
  QUALITY_CHOICES,
  RECOMMENDED,
  withDpi,
  withPreset,
  withQuality,
  type CompressOptions,
  type Preset,
} from "../../../../lib/compress";
import { formatBytes, pagesLabel } from "../../../../lib/format";
import { estimateKey, useCompress } from "../../../../store/compress";
import type { OpenDocument } from "../../../../store/documents";
import { compressedName, saveCompressed } from "../../../../store/saveActions";
import { useSettings } from "../../../../store/settings";
import { InspectorSection, ToolInspector } from "../Inspector";
import { JobAction } from "../JobAction";

const ORIGINAL = "original";

function EstimateBox({ doc, options }: { doc: OpenDocument; options: CompressOptions }) {
  const estimate = useCompress((s) => s.estimates[estimateKey(doc.docId, options)]);
  if (estimate && "error" in estimate) {
    return (
      <p role="alert" className="t-body-sm border border-border-error bg-bg-error-subtle p-3.5 text-text-primary">
        {estimate.error}
      </p>
    );
  }
  const before = doc.sizeBytes;
  const after = estimate ? Math.min(estimate.estBytes, before) : null;
  const images = estimate && `${estimate.imageCount} ${estimate.imageCount === 1 ? "IMAGE" : "IMAGES"}`;
  return (
    <div className="flex flex-col gap-2.5 border border-border-default bg-bg-raised p-3.5">
      <div className="flex items-center gap-2">
        <span className="t-mono-md whitespace-nowrap text-text-secondary">{formatBytes(before)}</span>
        <Icon icon={ArrowRight} size={14} className="shrink-0 text-icon-muted" />
        <span className="t-mono-metric flex-1 whitespace-nowrap text-text-primary">
          {after === null ? "..." : formatBytes(after)}
        </span>
        {after !== null && <ChangeBadge before={before} after={after} />}
      </div>
      <div className="h-1.5 bg-data-track" role="presentation">
        <div
          className="h-full bg-data-signal"
          style={{ width: `${after === null ? 0 : Math.max(1, (after / before) * 100)}%` }}
        />
      </div>
      <p className="t-mono-caps text-text-secondary">
        {after === null
          ? "WORKING OUT THE SIZE"
          : `${after < before ? "ESTIMATE" : "NOTHING TO GAIN"} · ${images} · ${pagesLabel(doc.pageCount)}`}
      </p>
    </div>
  );
}

function PresetCard({
  preset,
  selected,
  size,
  onSelect,
}: {
  preset: Preset;
  selected: boolean;
  size: string;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={`flex items-center gap-3 border p-3 text-left transition-colors duration-150 ${
        selected ? "border-border-signal bg-bg-signal-subtle" : "border-border-default hover:bg-bg-hover"
      }`}
    >
      <span
        className={`flex size-3.5 shrink-0 items-center justify-center ${
          selected ? "border-2 border-border-signal" : "border border-border-strong"
        }`}
      >
        {selected && <span className="size-1.5 bg-bg-signal" />}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-center gap-2">
          <span className="t-label-lg text-text-primary">{preset.name}</span>
          {preset.id === RECOMMENDED && <span className="t-mono-caps text-text-signal">RECOMMENDED</span>}
        </span>
        <span className="t-body-sm text-text-secondary">{preset.hint}</span>
      </span>
      <span className="t-mono-sm shrink-0 text-text-secondary">{size}</span>
    </button>
  );
}

/** The standard choices, plus the current value if it is not one of them. */
const choices = (list: number[], current: number | null): number[] =>
  [...new Set(current === null ? list : [...list, current])].sort((a, b) => b - a);

export function CompressInspector({ doc, options }: { doc: OpenDocument; options: CompressOptions }) {
  const { docId, sizeBytes } = doc;
  const { setOptions, estimate } = useCompress.getState();
  const estimates = useCompress((s) => s.estimates);
  useSettings((s) => s.settings.nameSuffix); // the file name depends on it
  const preset = presetOf(options);
  const set = (change: Partial<CompressOptions>) => setOptions(docId, { ...options, ...change });

  // What is on screen first, then the other presets.
  useEffect(() => {
    estimate(docId, [options, ...PRESETS.map((p) => withPreset(options, p.id))]);
  }, [estimate, docId, options]);

  const sizeOf = (p: Preset) => {
    const e = estimates[estimateKey(docId, withPreset(options, p.id))];
    if (!e) return "...";
    return "error" in e ? "-" : formatBytes(Math.min(e.estBytes, sizeBytes));
  };

  return (
    <ToolInspector
      title="Compress"
      hint="RUNS LOCALLY · NO UPLOAD"
      footer={
        <JobAction
          docId={docId}
          tools={["compress"]}
          icon={Shrink}
          label="Compress & save copy"
          target={compressedName(doc.name)}
          disabled={false}
          onRun={() => void saveCompressed(docId, options)}
        />
      }
    >
      <EstimateBox doc={doc} options={options} />
      <InspectorSection label="PRESET">
        <div role="radiogroup" aria-label="Preset" className="flex flex-col gap-2">
          {PRESETS.map((p) => (
            <PresetCard
              key={p.id}
              preset={p}
              selected={preset?.id === p.id}
              size={sizeOf(p)}
              onSelect={() => set(withPreset(options, p.id))}
            />
          ))}
        </div>
      </InspectorSection>
      <InspectorSection label={preset ? "ADVANCED" : "ADVANCED · CUSTOM"}>
        <SelectRow<string | number>
          label="Image resolution"
          value={options.dpi ?? ORIGINAL}
          options={[
            { value: ORIGINAL, label: "Original" },
            ...choices(DPI_CHOICES, options.dpi).map((value) => ({ value, label: `${value} DPI` })),
          ]}
          onChange={(v) => set(withDpi(options, typeof v === "number" ? v : null))}
        />
        <SelectRow<string | number>
          label="JPEG quality"
          value={options.quality ?? ORIGINAL}
          options={[
            { value: ORIGINAL, label: "Lossless" },
            ...choices(QUALITY_CHOICES, options.quality).map((value) => ({ value, label: String(value) })),
          ]}
          onChange={(v) => set(withQuality(options, typeof v === "number" ? v : null))}
        />
        <Checkbox label="Strip metadata" checked={options.stripMetadata} onChange={(stripMetadata) => set({ stripMetadata })} />
        <Checkbox label="Remove unused objects" checked={options.removeUnused} onChange={(removeUnused) => set({ removeUnused })} />
        <Checkbox label="Convert to grayscale" checked={options.grayscale} onChange={(grayscale) => set({ grayscale })} />
      </InspectorSection>
    </ToolInspector>
  );
}
