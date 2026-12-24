import type { ReactNode } from "react";
import { PaintBucket, PenLine } from "lucide-react";
import { LayoutGallery, PptxEditor, useEditorDialog, useEditorState, useEditorValueCommand, useFontFamily, usePptxEditor } from "@pptx-editor.dev/react";
import { Button } from "../../components/Button";
import { Checkbox } from "../../components/Checkbox";
import { Select } from "../../components/Select";
import { ColorMenu, Swatches } from "../office/ColorMenu";
import { FONTS, withValue } from "../office/fonts";
import { useShownColor } from "./DeckTools";

const SIZES = [8, 10, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 44, 48, 54, 60, 72, 80, 96];
const WIDTHS = [0.5, 1, 1.5, 2, 3, 4, 6, 8];
const SPACINGS = [0.9, 1, 1.15, 1.5, 2];
const MIXED = "Mixed";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="t-mono-caps m-0 text-text-secondary">{title}</h2>
      {children}
    </section>
  );
}

function Text() {
  const font = useFontFamily();
  const size = useEditorValueCommand("font.size");
  const spacing = useEditorValueCommand("list.lineSpacing");
  const place = useEditorValueCommand("paragraph.valign");
  if (!font.isEnabled) return null;
  const fonts = withValue([...font.options, ...FONTS], font.value).map((f) => ({ value: f, label: f }));
  const numbers = (list: readonly number[], value: number | null) => {
    const shown = withValue(list, value).map((n) => ({ value: n, label: String(n) }));
    return value === null ? [{ value: 0, label: "-" }, ...shown] : shown;
  };
  const points = size.value === null ? null : Math.round(size.value * 10) / 10;
  return (
    <Section title="TEXT">
      <div className="flex gap-1.5">
        <Select label="Font" className="min-w-0 flex-1" value={font.value ?? ""} options={font.value ? fonts : [{ value: "", label: MIXED }, ...fonts]} onChange={(v) => v && font.setValue(v)} />
        <Select label="Size" className="w-16" value={points ?? 0} options={numbers(SIZES, points)} onChange={(v) => void (v && size.execute(v))} />
      </div>
      <div className="flex gap-1.5">
        <Select
          label="Place in the box"
          className="min-w-0 flex-1"
          value={place.value ?? ""}
          options={[...(place.value ? [] : [{ value: "" as const, label: MIXED }]), { value: "t", label: "Top" }, { value: "ctr", label: "Middle" }, { value: "b", label: "Bottom" }]}
          onChange={(v) => void (v && place.execute(v))}
        />
        <Select label="Line spacing" className="w-16" value={spacing.value ?? 0} options={numbers(SPACINGS, spacing.value)} onChange={(v) => void (v && spacing.execute(v))} />
      </div>
    </Section>
  );
}

function Fill() {
  const fill = useEditorValueCommand("shape.fill");
  const line = useEditorValueCommand("shape.lineColor");
  const width = useEditorValueCommand("shape.lineWidth");
  const shown = useShownColor();
  if (!fill.isEnabled && !line.isEnabled) return null;
  return (
    <>
      {fill.isEnabled && (
        <Section title="FILL">
          <Swatches value={shown(fill.value)} onPick={(c) => void fill.execute(c.slice(1))} />
          <Button variant="secondary" icon={PaintBucket} onClick={() => void fill.execute(null)}>
            No fill
          </Button>
        </Section>
      )}
      {line.isEnabled && (
        <Section title="LINE">
          <div className="flex items-center gap-1.5">
            <ColorMenu label="Line colour" icon={PenLine} value={shown(line.value)} none="No line" onPick={(c) => void line.execute(c?.slice(1) ?? null)} />
            <Select
              label="Line width"
              className="flex-1"
              value={width.value ?? 0}
              options={[...(width.value === null ? [{ value: 0, label: "-" }] : []), ...withValue(WIDTHS, width.value).map((w) => ({ value: w, label: `${w} pt` }))]}
              onChange={(v) => void (v && width.execute(v))}
            />
          </div>
        </Section>
      )}
    </>
  );
}

const TRANSITIONS = [["none", "None"], ["cut", "Cut"], ["fade", "Fade"], ["push", "Push"], ["wipe", "Wipe"], ["split", "Split"]] as const;
const DURATIONS = [200, 400, 700, 1000, 1500, 2000];

function Slide() {
  const editor = usePptxEditor();
  const layout = useEditorState((s) => s.slides[s.currentSlide]?.layoutId ?? "");
  const at = useEditorState((s) => s.currentSlide);
  const hidden = useEditorState((s) => s.slides[s.currentSlide]?.hidden ?? false);
  const transition = useEditorState((s) => s.animations?.transition ?? null);
  const setup = useEditorDialog("pageSetup");
  const background = useEditorDialog("background");
  const kind = transition?.kind ?? "none";
  const kinds: { value: string; label: string }[] = TRANSITIONS.map(([value, label]) => ({ value, label }));
  if (!kinds.some((k) => k.value === kind)) kinds.push({ value: kind, label: "Another one" });
  const set = (change: { kind?: (typeof TRANSITIONS)[number][0]; durationMs?: number }, all = false) =>
    void editor?.exec({ type: "setTransition", ...change, ...(all ? { indices: editor.snapshot().slides.map((s) => s.index) } : {}) });
  return (
    <>
      <Section title="LAYOUT">
        <div className="pptx-editor">
          <LayoutGallery className="deck-two" value={layout} onChange={(layoutId) => void editor?.exec({ type: "applyLayout", layoutId })} />
        </div>
      </Section>
      <Section title="SLIDE">
        <Button variant="secondary" onClick={() => background.open()}>
          Background
        </Button>
        <Button variant="secondary" onClick={() => setup.open()}>
          Slide size
        </Button>
        <Checkbox label="Hide in the show" checked={hidden} onChange={(on) => void editor?.exec({ type: "setSlidesHidden", indices: [at], hidden: on })} />
      </Section>
      <Section title="TRANSITION">
        <div className="flex gap-1.5">
          <Select
            label="Transition"
            className="min-w-0 flex-1"
            value={kind as string}
            options={kinds}
            onChange={(v) => {
              const known = TRANSITIONS.find(([value]) => value === v);
              if (known) set({ kind: known[0] });
            }}
          />
          {kind !== "none" && kind !== "cut" && transition && (
            <Select
              label="Duration"
              className="w-24"
              value={transition.durationMs}
              options={withValue(DURATIONS, transition.durationMs).map((ms) => ({ value: ms, label: `${ms} ms` }))}
              onChange={(durationMs) => set({ durationMs })}
            />
          )}
        </div>
        <Button
          variant="secondary"
          onClick={() => {
            const known = TRANSITIONS.find(([value]) => value === kind);
            if (known) set({ kind: known[0], ...(transition && known[0] !== "none" ? { durationMs: transition.durationMs } : {}) }, true);
          }}
        >
          Use on all slides
        </Button>
      </Section>
    </>
  );
}

/** What can be set for the selection, or for the slide when nothing is selected (Figma 77:1029). */
export function DeckPanel() {
  const nothing = useEditorState((s) => s.selection.kind === "none");
  const chart = useEditorState((s) => Boolean(s.chart));
  if (chart)
    return (
      <aside aria-label="Settings of the chart" className="pptx-editor flex w-80 shrink-0 bg-bg-base">
        <PptxEditor.SidePanel tab="chart" />
      </aside>
    );
  return (
    <aside aria-label="Settings of the selection" className="flex w-70 shrink-0 flex-col gap-4 overflow-y-auto bg-bg-base p-4">
      {nothing ? (
        <Slide />
      ) : (
        <>
          <Text />
          <Fill />

        </>
      )}
    </aside>
  );
}
