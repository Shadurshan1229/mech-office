import { invoke } from "@tauri-apps/api/core";
import "../../styles/globals.css";
import "../preview/document.css";
import "./print.css";

/** Finished pages from Write, Grid and Deck bring their own look (pagesPdf.ts). */
const LOOKS: Record<string, () => Promise<unknown>> = {
  word: () => import("../write/write.css"),
  slides: () => import("../deck/print.css"),
  grid: () => import("../grid/print.css"),
};

function showPages(html: string): HTMLElement {
  const root = document.createElement("main");
  root.innerHTML = html;
  for (const el of root.querySelectorAll<HTMLElement | SVGElement>("[data-style]")) el.style.cssText = el.dataset.style!;
  document.querySelector("article")!.replaceWith(root);
  return root;
}

/** The hidden page that print.rs turns into a PDF. */
async function show(): Promise<void> {
  const content = await invoke<{ title: string; html: string; look: string | null } | null>("print_content");
  if (!content) return;
  document.title = content.title;
  let page = document.querySelector<HTMLElement>("article")!;
  if (content.look) {
    await LOOKS[content.look]?.();
    page = showPages(content.html);
  } else page.innerHTML = content.html;
  // A picture that cannot be read must not stop the rest.
  await Promise.allSettled([...page.querySelectorAll("img")].map((image) => image.decode()));
  await document.fonts.ready;
  await invoke("print_ready");
}

void show();
