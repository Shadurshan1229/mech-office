import JSZip from "jszip";
import { paintSemanticLayout } from "@docx-editor.dev/core/output";
import type { useDocxEditor } from "@docx-editor.dev/react";
import type { PrintPage } from "../office/pagesPdf";

export type Editor = NonNullable<ReturnType<typeof useDocxEditor>>;
type Paint = NonNullable<Parameters<typeof paintSemanticLayout>[2]>;

const POINT = 96 / 72;

/** Where each picture of the pages is stored in the file, by the name that the painter asks for. */
function pictureParts(layout: object): Map<string, string> {
  const parts = new Map<string, string>();
  const seen = new Set<object>();
  const open: object[] = [layout];
  while (open.length > 0) {
    const at = open.pop()!;
    if (seen.has(at)) continue;
    seen.add(at);
    const { kind, partName, contentId } = at as { kind?: unknown; partName?: unknown; contentId?: unknown };
    if (kind === "ready" && typeof partName === "string" && typeof contentId === "string") parts.set(contentId, partName);
    for (const value of at instanceof Map ? at.values() : Object.values(at)) {
      if (typeof value === "object" && value !== null && !ArrayBuffer.isView(value)) open.push(value as object);
    }
  }
  return parts;
}

/** All pages, also those that were never on the screen. */
export async function drawPages(editor: Editor): Promise<PrintPage[]> {
  const layout = editor.surface?.layout();
  if (!layout) return [];
  const parts = pictureParts(layout);
  const pictures = new Map<string, string>();
  if (parts.size > 0) {
    const zip = await JSZip.loadAsync(await editor.save());
    for (const [id, part] of parts) {
      const data = await zip.file(part.replace(/^\//, ""))?.async("base64");
      if (data) pictures.set(id, data);
    }
  }
  const imageUrlPort: Paint["imageUrlPort"] = {
    create: (handle, mime) => {
      const data = pictures.get(handle.contentId);
      return data ? `data:${mime};base64,${data}` : "data:,";
    },
    revoke: () => {},
  };
  const root = document.createElement("div");
  paintSemanticLayout(root, layout, { scale: POINT, showParagraphMarks: false, imageUrlPort });
  const pages = [...root.querySelectorAll<HTMLElement>(".docx-page")];
  return layout.pages.map((page, i) => ({ element: pages[i]!, size: [page.box.width, page.box.height] }));
}
