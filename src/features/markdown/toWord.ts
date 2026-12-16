import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  HeadingLevel,
  ImageRun,
  LevelFormat,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
  type ILevelsOptions,
  type IParagraphOptions,
  type IRunOptions,
  type ParagraphChild,
} from "docx";

/**
 * Builds a Word file from a finished page (exports.ts). Headings, lists and tables become Word's
 * own, so the document can be edited further.
 */

const HEADINGS = {
  H1: HeadingLevel.HEADING_1,
  H2: HeadingLevel.HEADING_2,
  H3: HeadingLevel.HEADING_3,
  H4: HeadingLevel.HEADING_4,
  H5: HeadingLevel.HEADING_5,
  H6: HeadingLevel.HEADING_6,
} as const;
/** In half points. */
const HEADING_SIZES = [36, 28, 24, 22, 22, 22];
const MONO = "Consolas";
/** Twentieths of a point: how far each level of a list or quote moves in. */
const STEP = 400;
/** Widest picture that fits the page, in pixels. */
const MAX_WIDTH = 600;

type Run = Omit<IRunOptions, "children">;
type Block = Paragraph | Table;
/** What all paragraphs of a quote or note share. */
type Around = { level: number; fill?: string };

/** Colours come from the light tokens: paper is white. Word wants them without #. */
function tokens() {
  const probe = document.createElement("div");
  probe.dataset.theme = "light";
  document.body.append(probe);
  const style = getComputedStyle(probe);
  const read = (name: string) => style.getPropertyValue(name).trim().slice(1, 7).toUpperCase();
  const found = { line: read("--border-default"), fill: read("--bg-hover"), link: read("--text-signal"), quiet: read("--text-secondary") };
  probe.remove();
  return found;
}

/** Word joins tables and shaded paragraphs that follow each other. This keeps them apart. */
const gap = () => new Paragraph({ spacing: { before: 0, after: 0, line: 200, lineRule: "exact" } });

const isBlock = (node: Node): node is HTMLElement =>
  node instanceof HTMLElement &&
  /^(H[1-6]|P|UL|OL|LI|DL|DT|DD|BLOCKQUOTE|PRE|TABLE|HR|DIV|SECTION|ARTICLE|HEADER|FOOTER|MAIN|ASIDE|DETAILS|SUMMARY|FIGURE|FIGCAPTION|CENTER|ADDRESS)$/.test(node.nodeName);

class Writer {
  readonly colours = tokens();
  /** Each numbered list counts for itself. */
  readonly lists: { reference: string; levels: ILevelsOptions[] }[] = [];

  async runs(parent: Node, run: Run = {}): Promise<ParagraphChild[]> {
    const out: ParagraphChild[] = [];
    for (const node of parent.childNodes) out.push(...(await this.run(node, run)));
    return out;
  }

  private async run(node: Node, run: Run): Promise<ParagraphChild[]> {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = (node.textContent ?? "").replace(/\s+/g, " ");
      return text ? [new TextRun({ ...run, text })] : [];
    }
    if (!(node instanceof HTMLElement)) return [];
    const code: Run = { ...run, font: MONO, shading: { type: ShadingType.CLEAR, fill: this.colours.fill } };
    switch (node.nodeName) {
      case "BR":
        return [new TextRun({ break: 1 })];
      case "STRONG":
      case "B":
      case "SUMMARY":
        return this.runs(node, { ...run, bold: true });
      case "EM":
      case "I":
        return this.runs(node, { ...run, italics: true });
      case "DEL":
      case "S":
        return this.runs(node, { ...run, strike: true });
      case "U":
      case "INS":
        return this.runs(node, { ...run, underline: {} });
      case "SUB":
        return this.runs(node, { ...run, subScript: true });
      case "SUP":
        return this.runs(node, { ...run, superScript: true });
      case "CODE":
      case "KBD":
      case "SAMP":
        return this.runs(node, code);
      case "INPUT":
        if (node.getAttribute("type") !== "checkbox") return [];
        return [new TextRun({ ...run, text: node.hasAttribute("checked") ? "☑ " : "☐ ", font: "Segoe UI Symbol" })];
      case "IMG":
        return this.picture(node as HTMLImageElement);
      case "A": {
        const link = node.getAttribute("href") ?? "";
        if (!/^(https?|mailto):/i.test(link)) return this.runs(node, run);
        const children = await this.runs(node, { ...run, color: this.colours.link, underline: {} });
        return [new ExternalHyperlink({ link, children })];
      }
      default:
        return this.runs(node, run);
    }
  }

  private async picture(image: HTMLImageElement): Promise<ParagraphChild[]> {
    const loaded = new Image();
    loaded.src = image.getAttribute("src") ?? "";
    try {
      await loaded.decode();
    } catch {
      return image.alt ? [new TextRun({ text: image.alt, italics: true })] : [];
    }
    const given = Number.parseInt(image.getAttribute("width") ?? "", 10);
    const natural = loaded.naturalWidth || MAX_WIDTH;
    const width = Math.min(given > 0 ? given : natural, MAX_WIDTH);
    const height = Math.max(Math.round((width * (loaded.naturalHeight || natural)) / natural), 1);
    const kind = /^data:image\/(png|jpeg|gif);base64,/.exec(loaded.src)?.[1];
    let source = loaded.src;
    if (!kind) {
      // Word does not know WebP, AVIF and others.
      const canvas = document.createElement("canvas");
      [canvas.width, canvas.height] = [loaded.naturalWidth || width * 2, loaded.naturalHeight || height * 2];
      canvas.getContext("2d")!.drawImage(loaded, 0, 0, canvas.width, canvas.height);
      source = canvas.toDataURL("image/png");
    }
    const data = Uint8Array.from(atob(source.slice(source.indexOf(",") + 1)), (c) => c.charCodeAt(0));
    const type = kind === "jpeg" ? "jpg" : kind === "gif" ? "gif" : "png";
    const altText = { name: image.alt || "Picture", description: image.alt, title: image.alt };
    return [new ImageRun({ type, data, transformation: { width, height }, altText })];
  }

  private paragraph(children: ParagraphChild[], around: Around, more: IParagraphOptions = {}): Paragraph {
    return new Paragraph({
      spacing: { after: 140, line: 290 },
      indent: around.level > 0 ? { left: around.level * STEP } : undefined,
      shading: around.fill ? { type: ShadingType.CLEAR, fill: around.fill } : undefined,
      ...more,
      children,
    });
  }

  /** Text between blocks becomes paragraphs of its own. `first` is for the first one, such as the mark of a list. */
  async blocks(parent: HTMLElement | DocumentFragment, around: Around = { level: 0 }, first?: IParagraphOptions): Promise<Block[]> {
    const out: Block[] = [];
    let loose = document.createElement("div");
    let options = first;
    const flush = async () => {
      if (loose.textContent?.trim() || loose.querySelector("img, input")) {
        out.push(this.paragraph(await this.runs(loose), around, options));
        options = undefined;
      }
      loose = document.createElement("div");
    };
    for (const node of parent.childNodes) {
      if (!isBlock(node)) {
        loose.append(node.cloneNode(true));
        continue;
      }
      await flush();
      const made = await this.block(node, around, options);
      if (made.length > 0) options = undefined;
      out.push(...made);
    }
    await flush();
    return out;
  }

  private async block(node: HTMLElement, around: Around, first?: IParagraphOptions): Promise<Block[]> {
    const align = node.getAttribute("align");
    const alignment = align === "center" ? AlignmentType.CENTER : align === "right" ? AlignmentType.RIGHT : undefined;
    switch (node.nodeName) {
      case "H1":
      case "H2":
      case "H3":
      case "H4":
      case "H5":
      case "H6": {
        const heading = HEADINGS[node.nodeName];
        return [new Paragraph({ heading, alignment, keepNext: true, children: await this.runs(node) })];
      }
      case "P":
      case "FIGCAPTION":
        return [this.paragraph(await this.runs(node), around, { alignment, ...first })];
      case "SUMMARY":
      case "DT":
        return [this.paragraph(await this.runs(node, { bold: true }), around, { alignment, ...first })];
      case "DD":
        return this.blocks(node, { ...around, level: around.level + 1 });
      case "UL":
      case "OL":
        return this.list(node, around);
      case "BLOCKQUOTE":
        return [...(await this.blocks(node, { level: around.level + 1, fill: this.colours.fill })), gap()];
      case "PRE": {
        const lines = (node.textContent ?? "").replace(/\n$/, "").split("\n");
        const children = lines.map((text, i) => new TextRun({ text, break: i > 0 ? 1 : 0, font: MONO, size: 18 }));
        return [this.paragraph(children, { ...around, fill: this.colours.fill }, { spacing: { before: 0, after: 0, line: 260 } }), gap()];
      }
      case "TABLE":
        return this.table(node as HTMLTableElement);
      case "HR":
        return [new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 6, space: 1, color: this.colours.line } }, spacing: { after: 240 } })];
      default:
        // The head of a code block only says which language it is.
        if (node.classList.contains("md-code-head")) return [];
        return this.blocks(node, around, first);
    }
  }

  private async list(list: HTMLElement, around: Around): Promise<Block[]> {
    const out: Block[] = [];
    const level = around.level;
    const left = (level + 1) * STEP;
    let reference = "bullets";
    if (list.nodeName === "OL") {
      reference = `numbers-${this.lists.length}`;
      const start = Number(list.getAttribute("start") ?? 1);
      this.lists.push({
        reference,
        levels: [{ level: 0, format: LevelFormat.DECIMAL, text: "%1.", start, alignment: AlignmentType.START }],
      });
    }
    for (const item of list.children) {
      if (!(item instanceof HTMLElement)) continue;
      const isTask = item.querySelector(":scope > input, :scope > p > input") !== null;
      const spacing = { after: 60, line: 290 };
      const first: IParagraphOptions = isTask
        ? { spacing, indent: { left, hanging: 300 } }
        : { spacing, numbering: { reference, level: list.nodeName === "OL" ? 0 : Math.min(level, 8) }, indent: { left, hanging: 300 } };
      out.push(...(await this.blocks(item, { ...around, level: level + 1 }, first)));
    }
    return out;
  }

  private async table(table: HTMLTableElement): Promise<Block[]> {
    const rows = await Promise.all(
      [...table.rows].map(async (row) => {
        const cells = await Promise.all(
          [...row.cells].map(async (cell) => {
            const head = cell.nodeName === "TH";
            const align = cell.getAttribute("align");
            const alignment = align === "right" ? AlignmentType.RIGHT : align === "center" ? AlignmentType.CENTER : undefined;
            return new TableCell({
              columnSpan: cell.colSpan,
              rowSpan: cell.rowSpan,
              margins: { top: 60, bottom: 60, left: 110, right: 110 },
              shading: head ? { type: ShadingType.CLEAR, fill: this.colours.fill } : undefined,
              children: [new Paragraph({ alignment, children: await this.runs(cell, head ? { bold: true } : {}) })],
            });
          }),
        );
        return new TableRow({ children: cells, cantSplit: true, tableHeader: row.parentElement?.nodeName === "THEAD" });
      }),
    );
    if (rows.length === 0) return [];
    const line = { style: BorderStyle.SINGLE, size: 4, color: this.colours.line };
    const borders = { top: line, bottom: line, left: line, right: line, insideHorizontal: line, insideVertical: line };
    const made = new Table({ rows, borders, width: { size: 100, type: WidthType.PERCENTAGE } });
    return [made, gap()];
  }
}

export async function toWord(page: DocumentFragment, title: string, paper: { width: number; height: number }): Promise<Uint8Array> {
  const writer = new Writer();
  const children = await writer.blocks(page);
  const bullets: ILevelsOptions[] = Array.from({ length: 9 }, (_, level) => ({
    level,
    format: LevelFormat.BULLET,
    text: ["•", "◦", "▪"][level % 3]!,
    alignment: AlignmentType.START,
  }));
  const heading = (i: number) => ({
    run: { size: HEADING_SIZES[i]!, bold: true, font: "Calibri" },
    paragraph: { spacing: { before: i === 0 ? 240 : 300, after: 120 } },
  });
  const file = new Document({
    title,
    creator: "MECH Office",
    styles: {
      default: {
        document: { run: { font: "Calibri", size: 22 } },
        heading1: heading(0),
        heading2: heading(1),
        heading3: heading(2),
        heading4: heading(3),
        heading5: heading(4),
        heading6: heading(5),
      },
    },
    numbering: { config: [{ reference: "bullets", levels: bullets }, ...writer.lists] },
    sections: [{ properties: { page: { size: { width: Math.round(paper.width * 20), height: Math.round(paper.height * 20) } } }, children }],
  });
  return new Uint8Array(await (await Packer.toBlob(file)).arrayBuffer());
}
