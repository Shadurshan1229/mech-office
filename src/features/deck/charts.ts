import { installDrawingRenderers, type ChartRenderInput, type GeometryPath, type PathCommand } from "@pptx-editor.dev/core/layout";

// The editor reads and writes charts, and leaves their drawing to this hook. Everything here is measured in EMU from the top left of the chart.

type Drawn = NonNullable<ReturnType<NonNullable<Parameters<typeof installDrawingRenderers>[0]["chart"]>>>[number];
type Shape = Extract<Drawn, { kind: "shape" | "connector" }>;
type Fill = Shape["fill"];
type Color = Extract<Fill, { type: "solid" }>["color"];
type Xml = ChartRenderInput["chart"]["chartSpace"];
type Colors = ChartRenderInput["chart"]["colors"];
type Box = { x: number; y: number; w: number; h: number };
type Point = { x: number; y: number };

const PT = 12700;

const kids = (el: Xml | undefined, name: string): Xml[] => (el?.children.filter((c) => c.type === "element" && c.local === name) as Xml[]) ?? [];
const kid = (el: Xml | undefined, ...path: string[]): Xml | undefined => path.reduce<Xml | undefined>((at, name) => kids(at, name)[0], el);
const val = (el: Xml | undefined, name = "val"): string | undefined => el?.attrs.find((a) => a.local === name)?.value;
const on = (el: Xml | undefined): boolean => el !== undefined && !["0", "false"].includes(val(el) ?? "1");
const content = (el: Xml | undefined): string => el?.children.map((c) => (c.type === "text" ? c.value : content(c))).join("") ?? "";

const mix = (color: Color, white: number, black: number): Color => ({
  ...color,
  r: (color.r * (1 - black)) * (1 - white) + 255 * white,
  g: (color.g * (1 - black)) * (1 - white) + 255 * white,
  b: (color.b * (1 - black)) * (1 - white) + 255 * white,
});

function colorOf(holder: Xml | undefined, colors: Colors): Color | undefined {
  const el = holder?.children.find((c): c is Xml => c.type === "element" && c.local.endsWith("Clr"));
  if (!el) return undefined;
  const text = val(el) ?? "";
  let color: Color | undefined;
  if (el.local === "srgbClr") color = { r: parseInt(text.slice(0, 2), 16), g: parseInt(text.slice(2, 4), 16), b: parseInt(text.slice(4, 6), 16), a: 1 };
  else if (el.local === "schemeClr") color = colors.scheme.get(colors.colorMap.get(text) ?? text);
  else if (el.local === "sysClr") color = text === "window" ? { r: 255, g: 255, b: 255, a: 1 } : { r: 0, g: 0, b: 0, a: 1 };
  if (!color) return undefined;
  const part = (name: string) => (kid(el, name) ? Number(val(kid(el, name))) / 100000 : undefined);
  const lumMod = part("lumMod");
  const lumOff = part("lumOff");
  if (lumOff !== undefined) color = mix(color, lumOff, 0);
  else if (lumMod !== undefined) color = mix(color, 0, 1 - lumMod);
  const alpha = part("alpha");
  return alpha === undefined ? color : { ...color, a: alpha };
}

type Series = { name: string; values: (number | null)[]; xs: (number | null)[]; labels: string[]; props: Xml | undefined; points: Map<number, Xml>; index: number; marker: boolean; line: boolean };

/** The points that the file keeps next to the formula. */
function cached(holder: Xml | undefined): string[] {
  const kept = kid(holder, "strRef", "strCache") ?? kid(holder, "numRef", "numCache") ?? kid(holder, "strLit") ?? kid(holder, "numLit") ?? kid(holder, "multiLvlStrRef", "multiLvlStrCache");
  if (!kept) return [];
  const count = Math.min(Number(val(kid(kept, "ptCount")) ?? 0), 5000);
  const list: string[] = Array.from({ length: count }, () => "");
  for (const pt of kids(kid(kept, "lvl") ?? kept, "pt")) {
    const at = Number(val(pt, "idx"));
    if (at < count) list[at] = content(kid(pt, "v"));
  }
  return list;
}

const numbers = (list: string[]) => list.map((t) => (t.trim() === "" || Number.isNaN(Number(t)) ? null : Number(t)));

function seriesOf(group: Xml): Series[] {
  return kids(group, "ser").map((ser, i) => ({
    name: cached(kid(ser, "tx"))[0] || content(kid(ser, "tx", "v")) || `Series ${i + 1}`,
    values: numbers(cached(kid(ser, "val") ?? kid(ser, "yVal"))),
    xs: numbers(cached(kid(ser, "xVal"))),
    labels: cached(kid(ser, "cat")),
    props: kid(ser, "spPr"),
    points: new Map(kids(ser, "dPt").map((p) => [Number(val(kid(p, "idx"))), p])),
    index: Number(val(kid(ser, "idx")) ?? i),
    marker: val(kid(ser, "marker", "symbol")) !== "none",
    line: kid(ser, "spPr", "ln", "noFill") === undefined,
  }));
}

/** Round steps that cover the values, and always zero unless the file says otherwise. */
export function ticksFor(low: number, high: number, most = 6): number[] {
  if (low === high) high = low + 1;
  const rough = (high - low) / most;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= rough * 0.999) ?? power * 10;
  const first = Math.floor(low / step + 1e-9);
  const last = Math.ceil(high / step - 1e-9);
  return Array.from({ length: last - first + 1 }, (_, i) => Number(((first + i) * step).toPrecision(12)));
}

function format(value: number, code: string): string {
  if (code.includes("%")) return `${Number((value * 100).toFixed(code.includes(".0") ? 1 : 0))}%`;
  const decimals = /\.(0+)/.exec(code)?.[1]?.length;
  return value.toLocaleString("en-US", {
    useGrouping: code.includes(",") || Math.abs(value) >= 10000,
    ...(decimals === undefined ? { maximumFractionDigits: 4 } : { minimumFractionDigits: decimals, maximumFractionDigits: decimals }),
  });
}

/** A part of a ring, or of a pie when `inner` is 0. Angles start at the top and go clockwise. */
function slice(center: Point, outer: number, inner: number, from: number, to: number): PathCommand[] {
  const at = (r: number, angle: number): Point => ({ x: center.x + r * Math.sin(angle), y: center.y - r * Math.cos(angle) });
  const arc = (r: number, a: number, b: number): PathCommand[] => {
    const steps = Math.max(1, Math.ceil(Math.abs(b - a) / (Math.PI / 4)));
    const by = (b - a) / steps;
    const k = (4 / 3) * Math.tan(by / 4) * r;
    return Array.from({ length: steps }, (_, i) => {
      const [p, q] = [a + i * by, a + (i + 1) * by];
      const [s, e] = [at(r, p), at(r, q)];
      return { op: "C" as const, x1: s.x + k * Math.cos(p), y1: s.y + k * Math.sin(p), x2: e.x - k * Math.cos(q), y2: e.y - k * Math.sin(q), x: e.x, y: e.y };
    });
  };
  const start = at(outer, from);
  if (inner === 0) return [{ op: "M", ...center }, { op: "L", ...start }, ...arc(outer, from, to), { op: "Z" }];
  return [{ op: "M", ...start }, ...arc(outer, from, to), { op: "L", ...at(inner, to) }, ...arc(inner, to, from), { op: "Z" }];
}

class Sheet {
  readonly drawn: Drawn[] = [];
  readonly #input: ChartRenderInput;
  readonly #font: string;
  constructor(input: ChartRenderInput) {
    this.#input = input;
    this.#font = input.chart.theme.minorFont.latin ?? "Arial";
  }
  #shape(box: Box, rest: Partial<Shape>): void {
    const { frame } = this.#input;
    this.drawn.push({
      kind: "shape",
      nodeId: `${frame.nodeId}-chart-${this.drawn.length}`,
      partName: frame.partName,
      layer: frame.layer,
      name: "",
      hidden: false,
      xfrm: { x: box.x, y: box.y, cx: Math.max(box.w, 1), cy: Math.max(box.h, 1), rot: 0, flipH: false, flipV: false },
      geometry: { kind: "preset", preset: "rect", adjust: new Map() },
      fill: { type: "none" },
      ...rest,
    } as Shape);
  }
  rect(box: Box, color: Color): void {
    this.#shape(box, { fill: { type: "solid", color } });
  }
  path(commands: PathCommand[], look: { fill?: Color; line?: Color; width?: number }): void {
    const { cx, cy } = this.#input.frame.xfrm;
    const path: GeometryPath = { commands, fill: look.fill ? "norm" : "none", stroke: look.line !== undefined };
    this.#shape(
      { x: 0, y: 0, w: cx, h: cy },
      {
        geometry: { kind: "paths", paths: [path] },
        fill: look.fill ? { type: "solid", color: look.fill } : { type: "none" },
        ...(look.line
          ? { line: { fill: { type: "solid", color: look.line }, width: look.width ?? 9525, cap: "rnd", join: "round", miterLimit: 8, dash: "solid", compound: "sng" } }
          : {}),
      },
    );
  }
  line(points: Point[], color: Color, width: number): void {
    if (points.length > 1) this.path(points.map((p, i) => ({ op: i === 0 ? "M" : "L", x: p.x, y: p.y })), { line: color, width });
  }
  text(box: Box, text: string, look: { size: number; color: Color; align?: "l" | "ctr" | "r"; bold?: boolean }): void {
    const props = {
      size: look.size, bold: look.bold ?? false, italic: false, underline: "none", strike: "noStrike", caps: "none", spacing: 0, baseline: 0,
      latin: this.#font, ea: this.#font, cs: this.#font, fill: { type: "solid", color: look.color },
    } as const;
    const id = `${this.#input.frame.nodeId}-chart-text-${this.drawn.length}`;
    this.#shape(box, {
      textBox: true,
      text: {
        body: {
          lIns: 0, tIns: 0, rIns: 0, bIns: 0, anchor: "ctr", anchorCtr: false, wrap: "none", vert: "horz", rot: 0, upright: false, numCol: 1, spcCol: 0,
          autofit: { kind: "none" }, spcFirstLastPara: false,
        },
        paragraphs: [
          {
            nodeId: id, level: 0, align: look.align ?? "ctr", marL: 0, marR: 0, indent: 0, lineSpacing: { pct: 1 }, spaceBefore: { pts: 0 }, spaceAfter: { pts: 0 },
            bullet: null, defaultTab: 914400, tabs: [], rtl: false, eaLineBreak: true, latinLineBreak: false, hangingPunct: false,
            runs: [{ kind: "text", nodeId: `${id}-run`, text, props }], endProps: props,
          },
        ],
      },
    });
  }
}

const GROUPS = ["barChart", "bar3DChart", "lineChart", "line3DChart", "areaChart", "area3DChart", "pieChart", "pie3DChart", "doughnutChart", "scatterChart"];
/** A guess that is good enough to leave room for a label. */
const widthOf = (text: string, size: number) => text.length * size * 0.0056 * PT;

export function drawChart(input: ChartRenderInput): Drawn[] | null {
  const { chart, frame } = input;
  const root = kid(chart.chartSpace, "chart");
  const plot = kid(root, "plotArea");
  const groups = (plot?.children.filter((c) => c.type === "element" && GROUPS.includes(c.local)) as Xml[] | undefined) ?? [];
  const other = plot?.children.some((c) => c.type === "element" && c.local.endsWith("Chart") && !GROUPS.includes(c.local));
  if (!root || !plot || groups.length === 0 || other) return null;

  const { cx, cy } = frame.xfrm;
  const sheet = new Sheet(input);
  const scheme = (name: string): Color => chart.colors.scheme.get(chart.colors.colorMap.get(name) ?? name) ?? { r: 0, g: 0, b: 0, a: 1 };
  const ink = colorOf(kid(chart.chartSpace, "txPr", "p", "pPr", "defRPr", "solidFill"), chart.colors) ?? scheme("tx1");
  const soft: Color = { ...ink, a: 0.22 };
  const base = Number(val(kid(chart.chartSpace, "txPr", "p", "pPr", "defRPr"), "sz") ?? 0);
  const size = base || Math.round(Math.min(1400, Math.max(800, (Math.min(cx, cy) / PT) * 4.5)));
  const row = size * 0.01 * PT * 1.6;

  const all = groups.map((group) => ({ group, series: seriesOf(group) }));
  const kinds = (g: Xml) => g.local.replace("3D", "");
  const round = ["pieChart", "doughnutChart"].includes(kinds(groups[0]!));
  const auto = (i: number): Color => {
    const color = scheme(`accent${(i % 6) + 1}`);
    return i < 6 ? color : mix(color, 0.4, 0);
  };
  const paint = (props: Xml | undefined, i: number): Color => colorOf(kid(props, "solidFill"), chart.colors) ?? auto(i);
  const stroke = (s: Series): Color => colorOf(kid(s.props, "ln", "solidFill"), chart.colors) ?? paint(s.props, s.index);

  const area: Box = { x: cx * 0.03, y: cy * 0.03, w: cx * 0.94, h: cy * 0.94 };
  const back = colorOf(kid(chart.chartSpace, "spPr", "solidFill"), chart.colors);
  if (back) sheet.rect({ x: 0, y: 0, w: cx, h: cy }, back);

  const title = kid(root, "title");
  const single = all.length === 1 && all[0]!.series.length === 1 ? all[0]!.series[0]!.name : "";
  const heading = title ? content(kid(title, "tx", "rich")).trim() || cached(kid(title, "tx"))[0] || single : "";
  if (heading) {
    const big = Number(val(kid(title, "tx", "rich", "p", "pPr", "defRPr"), "sz") ?? size * 1.3);
    const height = big * 0.01 * PT * 1.7;
    sheet.text({ x: area.x, y: area.y, w: area.w, h: height }, heading, { size: big, color: ink });
    if (!on(kid(title, "overlay")) || !kid(title, "overlay")) {
      area.y += height;
      area.h -= height;
    }
  }

  const legend = kid(root, "legend");
  if (legend) {
    const first = all[0]!.series[0];
    const entries = round
      ? (first?.values ?? []).map((_, i) => ({ text: first?.labels[i] || String(i + 1), color: paint(kid(first?.points.get(i), "spPr"), i) }))
      : all.flatMap(({ group, series }) => series.map((s) => ({ text: s.name, color: ["lineChart", "scatterChart"].includes(kinds(group)) ? stroke(s) : paint(s.props, s.index) })));
    const place = val(kid(legend, "legendPos")) ?? "r";
    const mark = size * 0.01 * PT * 0.7;
    const wide = (text: string) => mark * 1.8 + widthOf(text, size);
    if (place === "t" || place === "b") {
      const gap = mark * 2;
      const total = entries.reduce((n, e) => n + wide(e.text) + gap, -gap);
      let x = area.x + Math.max(0, (area.w - total) / 2);
      const y = place === "t" ? area.y : area.y + area.h - row;
      for (const e of entries) {
        if (x > area.x + area.w - mark) break;
        sheet.rect({ x, y: y + (row - mark) / 2, w: mark, h: mark }, e.color);
        sheet.text({ x: x + mark * 1.6, y, w: wide(e.text), h: row }, e.text, { size, color: ink, align: "l" });
        x += wide(e.text) + gap;
      }
      area.h -= row * 1.3;
      if (place === "t") area.y += row * 1.3;
    } else {
      const width = Math.min(area.w * 0.35, Math.max(...entries.map((e) => wide(e.text)), 0));
      const x = place === "l" ? area.x : area.x + area.w - width;
      const shown = entries.slice(0, Math.max(1, Math.floor(area.h / row)));
      shown.forEach((e, i) => {
        const y = area.y + (area.h - shown.length * row) / 2 + i * row;
        sheet.rect({ x, y: y + (row - mark) / 2, w: mark, h: mark }, e.color);
        sheet.text({ x: x + mark * 1.6, y, w: width - mark * 1.6, h: row }, e.text, { size, color: ink, align: "l" });
      });
      area.w -= width + mark * 2;
      if (place === "l") area.x += width + mark * 2;
    }
  }

  /** What stands on a bar, a point or a slice. */
  const labelOf = (group: Xml, value: number, share?: number, name?: string): string => {
    const wants = kid(group, "ser", "dLbls") ?? kid(group, "dLbls");
    const code = val(kid(wants, "numFmt"), "formatCode") ?? "General";
    const parts = [on(kid(wants, "showCatName")) ? name : "", on(kid(wants, "showVal")) ? format(value, code) : "", on(kid(wants, "showPercent")) && share !== undefined ? `${Math.round(share * 100)}%` : ""];
    return parts.filter(Boolean).join(" ");
  };

  if (round) {
    const { group, series } = all[0]!;
    const rings = kinds(group) === "pieChart" ? series.slice(0, 1) : series;
    const center = { x: area.x + area.w / 2, y: area.y + area.h / 2 };
    const outer = Math.min(area.w, area.h) / 2;
    const hole = kinds(group) === "pieChart" ? 0 : Number(val(kid(group, "holeSize")) ?? 50) / 100;
    const band = (outer * (1 - hole)) / Math.max(rings.length, 1);
    rings.forEach((s, r) => {
      const total = s.values.reduce<number>((n, v) => n + Math.abs(v ?? 0), 0);
      let from = (Number(val(kid(group, "firstSliceAng")) ?? 0) * Math.PI) / 180;
      const inner = outer * hole + r * band;
      s.values.forEach((v, i) => {
        if (!v || total === 0) return;
        const share = Math.abs(v) / total;
        const to = from + share * 2 * Math.PI;
        sheet.path(slice(center, inner + band, inner, from, to), { fill: paint(kid(s.points.get(i), "spPr"), i), line: { r: 255, g: 255, b: 255, a: 1 }, width: 9525 });
        const text = labelOf(group, v, share, s.labels[i]);
        if (text) {
          const middle = (from + to) / 2;
          const reach = inner + band * (inner === 0 ? 0.65 : 0.5);
          const [w, h] = [outer, row];
          sheet.text({ x: center.x + reach * Math.sin(middle) - w / 2, y: center.y - reach * Math.cos(middle) - h / 2, w, h }, text, { size, color: { r: 255, g: 255, b: 255, a: 1 } });
        }
        from = to;
      });
    });
    return sheet.drawn;
  }

  const scatter = kinds(groups[0]!) === "scatterChart";
  const sideways = kinds(groups[0]!) === "barChart" && val(kid(groups[0], "barDir")) === "bar";
  const labels = all.flatMap((a) => a.series).find((s) => s.labels.length > 0)?.labels ?? [];
  const count = Math.max(1, labels.length, ...all.flatMap((a) => a.series.map((s) => s.values.length)));

  /** Where each value starts and ends: on the one below it when the chart stacks them. */
  const stacks = all.map(({ group, series }) => {
    const way = val(kid(group, "grouping")) ?? "standard";
    const stacked = way === "stacked" || way === "percentStacked";
    const up = new Array<number>(count).fill(0);
    const down = new Array<number>(count).fill(0);
    const sums = Array.from({ length: count }, (_, i) => series.reduce((n, s) => n + Math.abs(s.values[i] ?? 0), 0) || 1);
    const spans = series.map((s) =>
      Array.from({ length: count }, (_, i): [number, number] | null => {
        const raw = s.values[i] ?? null;
        if (raw === null) return null;
        const v = way === "percentStacked" ? raw / sums[i]! : raw;
        if (!stacked) return [0, v];
        const pile = v < 0 ? down : up;
        const from = pile[i]!;
        pile[i] = from + v;
        return [from, from + v];
      }),
    );
    return { stacked, percent: way === "percentStacked", spans };
  });
  const percent = stacks[0]!.percent;
  const reach = stacks.flatMap((s) => s.spans.flatMap((list) => list.flatMap((p) => p ?? [])));

  const axes = kids(plot, "valAx");
  const valueAxis = (scatter ? axes.find((a) => ["l", "r"].includes(val(kid(a, "axPos")) ?? "")) : undefined) ?? axes[0];
  const nameAxis = scatter ? axes.find((a) => a !== valueAxis) : (kid(plot, "catAx") ?? kid(plot, "dateAx"));
  const limits = (axis: Xml | undefined, values: number[], zero: boolean): number[] => {
    const fixed = (name: string) => (kid(axis, "scaling", name) ? Number(val(kid(axis, "scaling", name))) : undefined);
    const low = fixed("min") ?? Math.min(...values, zero ? 0 : Infinity);
    const high = fixed("max") ?? Math.max(...values, zero ? 0 : -Infinity);
    return ticksFor(Number.isFinite(low) ? low : 0, Number.isFinite(high) ? high : 1).filter((t) => t >= (fixed("min") ?? -Infinity) && t <= (fixed("max") ?? Infinity));
  };
  let ticks = limits(valueAxis, reach, true);
  if (percent) ticks = [0, 0.25, 0.5, 0.75, 1];
  if (ticks.length < 2) ticks = [ticks[0] ?? 0, (ticks[0] ?? 0) + 1];
  const code = percent ? "0%" : (val(kid(valueAxis, "numFmt"), "formatCode") ?? "General");
  const tickTexts = ticks.map((t) => format(t, code));
  const xTicks = scatter ? limits(nameAxis, all.flatMap((a) => a.series.flatMap((s) => s.xs.filter((x) => x !== null))), false) : [];

  const showValues = !on(kid(valueAxis, "delete")) || !kid(valueAxis, "delete");
  const showNames = !on(kid(nameAxis, "delete")) || !kid(nameAxis, "delete");
  const left = sideways ? (showNames ? Math.min(area.w * 0.35, Math.max(0, ...labels.map((l) => widthOf(l, size)))) : 0) : showValues ? Math.max(...tickTexts.map((t) => widthOf(t, size))) : 0;
  const pad = size * 0.01 * PT * 0.6;
  const inner: Box = { x: area.x + left + pad, y: area.y + row * 0.4, w: area.w - left - pad * 2, h: area.h - row * 0.4 - ((sideways ? showValues : showNames) ? row * 1.2 : 0) };

  const [low, high] = [ticks[0]!, ticks[ticks.length - 1]!];
  const along = (v: number) => (Math.min(Math.max(v, low), high) - low) / (high - low);
  const valueAt = (v: number) => (sideways ? inner.x + along(v) * inner.w : inner.y + inner.h - along(v) * inner.h);
  const backwards = val(kid(nameAxis, "scaling", "orientation")) === "maxMin";
  const step = (sideways ? inner.h : inner.w) / count;
  /** The start of a category. Sideways, the first one is at the bottom, as in PowerPoint. */
  const startAt = (i: number) => {
    const at = sideways === backwards ? i : count - 1 - i;
    return sideways ? inner.y + at * step : inner.x + at * step;
  };

  const grid = kid(valueAxis, "majorGridlines") !== undefined;
  ticks.forEach((t, i) => {
    const at = valueAt(t);
    if (grid || t === 0) sheet.line(sideways ? [{ x: at, y: inner.y }, { x: at, y: inner.y + inner.h }] : [{ x: inner.x, y: at }, { x: inner.x + inner.w, y: at }], t === 0 ? { ...ink, a: 0.6 } : soft, 9525);
    if (!showValues) return;
    if (sideways) sheet.text({ x: at - step, y: inner.y + inner.h + pad / 2, w: step * 2, h: row }, tickTexts[i]!, { size, color: ink });
    else sheet.text({ x: area.x, y: at - row / 2, w: left, h: row }, tickTexts[i]!, { size, color: ink, align: "r" });
  });
  const [xLow, xHigh] = [xTicks[0] ?? 0, xTicks[xTicks.length - 1] ?? 1];
  const across = (x: number) => inner.x + ((x - xLow) / (xHigh - xLow || 1)) * inner.w;
  if (scatter) for (const t of xTicks) sheet.text({ x: across(t) - row * 2, y: inner.y + inner.h + pad / 2, w: row * 4, h: row }, format(t, "General"), { size, color: ink });
  else if (showNames) {
    const widest = Math.max(1, ...labels.map((l) => widthOf(l, size) + pad));
    const every = sideways ? Math.ceil(row / step) : Math.ceil(widest / step);
    labels.forEach((text, i) => {
      if (i % every !== 0 || !text) return;
      if (sideways) sheet.text({ x: area.x, y: startAt(i), w: left, h: step }, text, { size, color: ink, align: "r" });
      else sheet.text({ x: startAt(i), y: inner.y + inner.h + pad / 2, w: step, h: row }, text, { size, color: ink });
    });
  }

  all.forEach(({ group, series }, g) => {
    const { spans, stacked } = stacks[g]!;
    const kind = kinds(group);
    const middle = (i: number) => startAt(i) + step / 2;
    if (kind === "barChart") {
      const gap = Number(val(kid(group, "gapWidth")) ?? 150) / 100;
      const beside = stacked ? 1 : series.length;
      const overlap = stacked ? 0 : Number(val(kid(group, "overlap")) ?? 0) / 100;
      const thick = step / (beside - (beside - 1) * overlap + gap);
      const varied = series.length === 1 && on(kid(group, "varyColors"));
      series.forEach((s, n) =>
        spans[n]!.forEach((span, i) => {
          if (!span) return;
          const place = startAt(i) + (thick * gap) / 2 + (stacked ? 0 : (sideways ? beside - 1 - n : n) * thick * (1 - overlap));
          const [a, b] = [valueAt(span[0]), valueAt(span[1])];
          const color = paint(kid(s.points.get(i), "spPr") ?? s.props, varied ? i : s.index);
          const box = sideways ? { x: Math.min(a, b), y: place, w: Math.abs(b - a), h: thick } : { x: place, y: Math.min(a, b), w: thick, h: Math.abs(b - a) };
          if (box.w >= 1 && box.h >= 1) sheet.rect(box, color);
          const text = labelOf(group, s.values[i] ?? 0, undefined, labels[i]);
          if (!text) return;
          if (stacked) sheet.text(box, text, { size, color: { r: 255, g: 255, b: 255, a: 1 } });
          else if (sideways) sheet.text({ x: box.x + box.w + pad / 2, y: box.y, w: row * 3, h: box.h }, text, { size, color: ink, align: "l" });
          else sheet.text({ x: box.x - thick, y: box.y - row, w: thick * 3, h: row }, text, { size, color: ink });
        }),
      );
      return;
    }
    const order = kind === "areaChart" && !stacked ? series.map((_, i) => series.length - 1 - i) : series.map((_, i) => i);
    for (const n of order) {
      const s = series[n]!;
      const width = Number(val(kid(s.props, "ln"), "w") ?? 28575);
      const points = Array.from({ length: count }, (_, i): Point | null => {
        if (scatter) {
          const [x, y] = [s.xs.length > 0 ? s.xs[i] : i + 1, s.values[i]];
          return x === null || x === undefined || y === null || y === undefined ? null : { x: across(x), y: valueAt(y) };
        }
        const span = spans[n]![i];
        return span ? { x: middle(i), y: valueAt(span[1]) } : null;
      });
      const there = points.filter((p) => p !== null);
      if (kind === "areaChart") {
        const floor = spans[n]!.flatMap((span, i) => (span ? [{ x: middle(i), y: valueAt(span[0]) }] : [])).reverse();
        if (there.length > 1) sheet.path([...[...there, ...floor].map((p, i): PathCommand => ({ op: i === 0 ? "M" : "L", ...p })), { op: "Z" }], { fill: paint(s.props, s.index) });
        continue;
      }
      if (s.line && !(scatter && val(kid(group, "scatterStyle")) === "marker")) {
        let run: Point[] = [];
        for (const p of [...points, null]) {
          if (p) run.push(p);
          else {
            sheet.line(run, stroke(s), width);
            run = [];
          }
        }
      }
      const dots = scatter ? s.marker || !s.line : s.marker && kid(group, "marker") !== undefined && on(kid(group, "marker"));
      const r = PT * 3;
      if (dots) for (const p of there) sheet.path(slice(p, r, 0, 0, 2 * Math.PI), { fill: stroke(s) });
      points.forEach((p, i) => {
        const text = p && labelOf(group, s.values[i] ?? 0, undefined, labels[i]);
        if (p && text) sheet.text({ x: p.x - row * 2, y: p.y - row - r, w: row * 4, h: row }, text, { size, color: ink });
      });
    }
  });
  return sheet.drawn;
}

/** A chart that cannot be drawn keeps the editor's placeholder, and is saved as it was. */
export function installCharts(): void {
  installDrawingRenderers({
    chart: (input) => {
      try {
        return drawChart(input);
      } catch {
        return null;
      }
    },
  });
}
