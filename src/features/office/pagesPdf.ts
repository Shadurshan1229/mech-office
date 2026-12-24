import { invoke } from "@tauri-apps/api/core";
import type { JobResult } from "../../lib/engine";

/** A picture as an address that another window can read. Our CSP lets nothing fetch, so it is drawn again. */
async function portable(address: string): Promise<string> {
  const image = new Image();
  image.src = address;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  canvas.getContext("2d")!.drawImage(image, 0, 0);
  return canvas.toDataURL("image/png");
}

/** Pictures that only this window knows become part of the page. */
async function settlePictures(page: Element): Promise<void> {
  await Promise.all(
    [...page.querySelectorAll("img, image")].map(async (picture) => {
      const name = picture.localName === "img" ? "src" : "href";
      const address = picture.getAttribute(name) ?? picture.getAttribute("xlink:href");
      if (address?.startsWith("blob:")) picture.setAttribute(name, await portable(address));
    }),
  );
}

/** The CSP blocks style attributes in text. The hidden page sets them one by one (print.ts). */
function carryStyles(page: Element): void {
  for (const el of [page, ...page.querySelectorAll("[style]")]) {
    const style = el.getAttribute("style");
    if (style === null) continue;
    el.setAttribute("data-style", style);
    el.removeAttribute("style");
  }
}

/** `size` is in points. */
export type PrintPage = { element: Element; size: [number, number] };

/** Prints finished pages as they are. They are changed for it, so give copies. `look` names the style sheet that they need (print.ts). */
export async function pagesToPdf(jobId: string, title: string, look: "word" | "slides", pages: PrintPage[], outPath: string): Promise<JobResult> {
  await Promise.all(pages.map((p) => settlePictures(p.element)));
  for (const page of pages) carryStyles(page.element);
  const html = pages.map((p) => `<section class="print-page" data-style="width:${p.size[0]}pt;height:${p.size[1] - 0.75}pt">${p.element.outerHTML}</section>`).join("");
  return invoke<JobResult>("export_pages_pdf", { jobId, content: { title, html, look }, sizes: pages.map((p) => p.size), outPath });
}
