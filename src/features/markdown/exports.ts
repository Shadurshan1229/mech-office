import { escapeHtml } from "../../lib/codeText";
import { exportDocument, exportMarkdownPdf, markdownPictureBytes } from "../../lib/markdownFile";
import { openInTool } from "../../shell/openFiles";
import { useJob } from "../../store/job";
import type { MarkdownDoc } from "../../store/markdown";
import { resolvePath } from "../../store/saveActions";
import { useUi } from "../../store/ui";
import documentCss from "../preview/document.css?raw";
import tokensCss from "../../styles/tokens.css?raw";
import { pictureChip, readMarkdown } from "../preview/markdown";
import { pathOf } from "../preview/MarkdownPreview";

export type Format = "pdf" | "docx" | "html";
export type ExportOptions = {
  format: Format;
  paper: "a4" | "letter";
  margin: "narrow" | "normal" | "wide";
  pageNumbers: boolean;
  /** Opens the new PDF in the PDF app. */
  openAfter: boolean;
};

/** In points. */
const PAPER = { a4: { width: 595.28, height: 841.89 }, letter: { width: 612, height: 792 } };
const MARGIN = { narrow: 36, normal: 56.7, wide: 85 };
const FILTER = {
  pdf: { name: "PDF", extensions: ["pdf"] },
  docx: { name: "Word document", extensions: ["docx"] },
  html: { name: "Web page", extensions: ["html"] },
};
const IMAGE_TYPE: Record<string, string> = { jpg: "jpeg", svg: "svg+xml", tif: "tiff" };

const dataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

/** The page with its pictures inside it, and without the parts that only work in the app. */
async function finishedPage(doc: MarkdownDoc): Promise<{ content: DocumentFragment; title: string }> {
  const { content, headings } = readMarkdown(doc.text);
  await Promise.all(
    [...content.querySelectorAll<HTMLImageElement>("img[data-address]")].map(async (image) => {
      const address = pathOf(image.dataset.address!);
      const ending = address.split(".").at(-1)!.toLowerCase();
      try {
        if (!doc.path) throw new Error("no folder");
        const bytes = await markdownPictureBytes(doc.path, address);
        image.src = await dataUrl(new Blob([bytes], { type: `image/${IMAGE_TYPE[ending] ?? ending}` }));
        delete image.dataset.address;
      } catch {
        pictureChip(image, `Not found: ${address}`);
      }
    }),
  );
  for (const button of content.querySelectorAll(".md-copy")) button.remove();
  // Paper has nothing to click on.
  for (const details of content.querySelectorAll("details")) details.open = true;
  return { content, title: headings[0]?.text || doc.name.replace(/\.[^.]+$/, "") };
}

const htmlOf = (content: DocumentFragment): string => {
  const holder = document.createElement("div");
  holder.append(content);
  return holder.innerHTML;
};

/** One file that needs nothing else. Without our fonts, the ones of the system step in. */
const webPage = (title: string, body: string): string => `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
${tokensCss}
${documentCss}
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg-raised); }
</style>
</head>
<body>
<main class="md-page">
${body}
</main>
</body>
</html>
`;

/** Resolves to false when nothing was written. */
export async function exportMarkdown(doc: MarkdownDoc, options: ExportOptions): Promise<boolean> {
  const { format } = options;
  if (useJob.getState().job?.status === "running") return false;
  const name = `${doc.name.replace(/\.[^.]+$/, "")}.${format}`;
  const outPath = await resolvePath(doc.path, name, false, FILTER[format]);
  if (outPath === null) return false;
  const paper = PAPER[options.paper];
  const result = await useJob.getState().run("markdown", doc.id, async (jobId) => {
    const { content, title } = await finishedPage(doc);
    if (format === "pdf") {
      const sheet = { ...paper, margin: MARGIN[options.margin] };
      return exportMarkdownPdf(jobId, { title, html: htmlOf(content) }, sheet, options.pageNumbers, outPath);
    }
    if (format === "html") return exportDocument(jobId, outPath, new TextEncoder().encode(webPage(title, htmlOf(content))));
    const { toWord } = await import("./toWord");
    return exportDocument(jobId, outPath, await toWord(content, title, paper));
  });
  if (!result) {
    useUi.getState().showNotice(`${name} was not written: ${useJob.getState().job?.error ?? "unknown reason"}`);
    return false;
  }
  if (format === "pdf" && options.openAfter) await openInTool(result.outputPaths[0]!, "pages");
  return true;
}
