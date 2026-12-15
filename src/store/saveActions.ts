import { open, save } from "@tauri-apps/plugin-dialog";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import {
  compressPdf,
  exportImages,
  imagesToPdf,
  pagesToImages,
  splitPdf,
  stampImages,
  writePagePlan,
  type StampImage,
} from "../lib/engine";
import type { CompressOptions } from "../lib/compress";
import { fileName } from "../lib/format";
import { exportNames, type ImageFormat, type ImageInfo } from "../lib/images";
import { flatten, type PlanPage } from "../lib/pagePlan";
import { folderOf, joinPath, mergedName, partName, safeName, stem, toolName, withPdf } from "../lib/outputName";
import { stamps } from "../lib/sign";
import { everyN, type Range } from "../lib/splitRanges";
import { useBoards, type Board, type SplitPlan } from "./boards";
import { useDocuments, type OpenDocument } from "./documents";
import type { SaveTo } from "./extractImages";
import { IMAGES_ID, useImageBoard } from "./imageBoard";
import { useJob, type JobTool } from "./job";
import type { PageImages } from "./pageImages";
import { useSettings } from "./settings";
import { useSign } from "./sign";
import { useStats } from "./stats";
import { useUi } from "./ui";

const source = (docId: string) => useDocuments.getState().docs.find((d) => d.docId === docId);

/** Files whose pages are in the output, in order of their sections. */
export function outputFiles(board: Board): string[] {
  const used = new Set(flatten(board.plan).map((p) => p.sourceDocId));
  return board.plan.map((s) => s.docId).filter((id) => used.has(id));
}

export function suggestedName(board: Board): string {
  const files = outputFiles(board).flatMap((id) => source(id)?.name ?? []);
  if (files.length > 1) return mergedName(files);
  return toolName(files[0] ?? "Untitled", useSettings.getState().settings.nameSuffix, "organized");
}

export const boardFileName = (board: Board): string =>
  board.outName?.trim() ? withPdf(safeName(board.outName)) : suggestedName(board);

async function showDialog<T>(dialog: () => Promise<T>): Promise<T | null> {
  try {
    return await dialog();
  } catch (e) {
    useUi.getState().showNotice(`The save dialog could not open: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}

const askPath = (folder: string, name: string) =>
  showDialog(() => save({ defaultPath: joinPath(folder, name), filters: [{ name: "PDF", extensions: ["pdf"] }] }));

/** Where a result goes, following the "save location" setting. Null if the user backed out. */
async function resolvePath(nextTo: string, name: string, ask: boolean): Promise<string | null> {
  const { saveLocation } = useSettings.getState().settings;
  const original = folderOf(nextTo);
  if (ask || saveLocation === "ask") return askPath(original, name);
  return joinPath(saveLocation === "next-to-original" ? original : saveLocation, name);
}

export const pickFolder = (start?: string): Promise<string | null> =>
  showDialog(() => open({ directory: true, defaultPath: start }));

/** Folder for results that are several files. Null if the user backed out. */
async function resolveFolder(nextTo: string): Promise<string | null> {
  const { saveLocation } = useSettings.getState().settings;
  if (saveLocation === "ask") return pickFolder(folderOf(nextTo));
  return saveLocation === "next-to-original" ? folderOf(nextTo) : saveLocation;
}

export function revealFile(path: string): void {
  revealItemInDir(path).catch(() => useUi.getState().showNotice(`${fileName(path)} is not there any more.`));
}

const isBusy = () => useJob.getState().job?.status === "running";

async function writePages(docId: string, tool: JobTool, pages: PlanPage[], name: string, ask: boolean): Promise<boolean> {
  const board = useBoards.getState().boards[docId];
  const first = pages[0] && source(pages[0].sourceDocId);
  if (!board || !first || isBusy()) return false;
  const path = await resolvePath(first.path, name, ask);
  if (path === null) return false;
  const files = new Set(pages.map((p) => p.sourceDocId)).size;
  const result = await useJob.getState().run(tool, docId, (jobId) =>
    writePagePlan(jobId, pages, path, {
      ...board.options,
      bookmarkPerFile: board.options.bookmarkPerFile && files > 1,
      keepAttachments: tool !== "extract-pages",
    }),
  );
  if (result) void useStats.getState().record(files);
  return result !== null;
}

/** The main action of Merge & organize. `ask` is "Save as". */
export async function saveBoard(docId: string, ask = false): Promise<void> {
  const board = useBoards.getState().boards[docId];
  if (!board) return;
  const { plan } = board;
  const tool = outputFiles(board).length > 1 ? "merge" : "organize";
  if (await writePages(docId, tool, flatten(plan), boardFileName(board), ask)) {
    useBoards.getState().patchBoard(docId, { savedPlan: plan });
  }
}

/** Writes the selected pages, in board order, to a new file. The board stays as it is. */
export async function extractSelected(docId: string): Promise<void> {
  const board = useBoards.getState().boards[docId];
  if (!board) return;
  const pages = flatten(board.plan).filter((p) => board.selected.has(p.key));
  const from = pages[0] && source(pages[0].sourceDocId);
  if (!from) return;
  const name = toolName(from.name, useSettings.getState().settings.nameSuffix, "extracted");
  await writePages(docId, "extract-pages", pages, name, false);
}

export function splitParts(split: SplitPlan, pageCount: number): Range[] {
  if (split.mode === "every") return everyN(pageCount, split.every);
  if (split.mode === "each") return everyN(pageCount, 1);
  return split.ranges;
}

export const partsFolder = (name: string): string => `${stem(name)} - parts`;

export async function saveSplit(docId: string): Promise<void> {
  const split = useBoards.getState().splits[docId];
  const doc = source(docId);
  if (!split || !doc || isBusy()) return;
  const parts = splitParts(split, doc.pageCount).map((r, i) => ({ ...r, name: partName(split.template, doc.name, i + 1) }));
  const outDir = await resolveFolder(doc.path);
  if (outDir === null) return;
  const result = await useJob.getState().run("split", docId, (jobId) =>
    splitPdf(jobId, docId, parts, outDir, split.newFolder ? partsFolder(doc.name) : null, split.keepBookmarks),
  );
  if (result) void useStats.getState().record(1);
}

export const compressedName = (name: string): string =>
  toolName(name, useSettings.getState().settings.nameSuffix, "compressed");

export async function saveCompressed(docId: string, options: CompressOptions): Promise<void> {
  const doc = source(docId);
  if (!doc || isBusy()) return;
  const path = await resolvePath(doc.path, compressedName(doc.name), false);
  if (path === null) return;
  const result = await useJob
    .getState()
    .run("compress", docId, (jobId) => compressPdf(jobId, docId, options, path), doc.sizeBytes);
  if (result && result.outputPaths.length > 0) void useStats.getState().record(1, doc.sizeBytes, result.outputBytes);
}

export const signedName = (name: string): string => toolName(name, useSettings.getState().settings.nameSuffix, "signed");

export async function saveSigned(docId: string): Promise<void> {
  const doc = source(docId);
  const { placements, options, date } = useSign.getState();
  const placed = placements[docId] ?? [];
  if (!doc || placed.length === 0 || isBusy()) return;
  const path = await resolvePath(doc.path, signedName(doc.name), false);
  if (path === null) return;
  const shownDate = options.addDate ? date : null;
  const work = stamps(placed, doc.pageSizes, options.everyPage, shownDate);
  const images: StampImage[] = work.signatures.map((signature) => ({ signature }));
  if (shownDate) images.push({ png: Array.from(shownDate.png) });
  const result = await useJob
    .getState()
    .run("sign", docId, (jobId) => stampImages(jobId, docId, images, work.stamps, options.flatten, path));
  if (result) void useStats.getState().record(1);
}

/** Several images go into a new folder, unless the user chose where. */
const imagesFolder = (doc: OpenDocument, to: SaveTo, count: number): string | null =>
  to.folder === null && count > 1 ? `${stem(doc.name)} - images` : null;

/** The folder as shown before saving. */
export function exportFolder(doc: OpenDocument, to: SaveTo, count: number): string {
  if (to.folder !== null) return to.folder;
  const { saveLocation } = useSettings.getState().settings;
  const parent = saveLocation === "next-to-original" || saveLocation === "ask" ? folderOf(doc.path) : saveLocation;
  const name = imagesFolder(doc, to, count);
  return name === null ? parent : joinPath(parent, name);
}

async function saveMany(
  tool: JobTool,
  doc: OpenDocument | undefined,
  to: SaveTo,
  count: number,
  work: (jobId: string, outDir: string, newFolder: string | null) => ReturnType<typeof exportImages>,
): Promise<void> {
  if (!doc || count === 0 || isBusy()) return;
  const outDir = to.folder ?? (await resolveFolder(doc.path));
  if (outDir === null) return;
  const result = await useJob.getState().run(tool, doc.docId, (jobId) => work(jobId, outDir, imagesFolder(doc, to, count)));
  if (!result) return;
  if (to.openFolder && result.outputPaths[0]) revealFile(result.outputPaths[0]);
  void useStats.getState().record(1);
}

export async function saveImages(docId: string, images: ImageInfo[], format: ImageFormat, to: SaveTo): Promise<void> {
  const doc = source(docId);
  const names = exportNames(images.map((i) => i.page), to.template, stem(doc?.name ?? ""));
  const list = images.map((image, i) => ({ id: image.id, name: names[i]! }));
  await saveMany("extract-images", doc, to, list.length, (jobId, outDir, newFolder) =>
    exportImages(jobId, docId, list, format, outDir, newFolder),
  );
}

/** `pages` are 1-based. */
export async function savePageImages(docId: string, pages: number[], options: PageImages): Promise<void> {
  const doc = source(docId);
  const { format, dpi, saveTo } = options;
  const names = exportNames(pages, saveTo.template, stem(doc?.name ?? ""));
  const list = pages.map((page, i) => ({ index: page - 1, name: names[i]! }));
  await saveMany("pdf-to-images", doc, saveTo, list.length, (jobId, outDir, newFolder) =>
    pagesToImages(jobId, docId, list, format, dpi, outDir, newFolder),
  );
}

export function imagesPdfName(): string {
  const { images, outName } = useImageBoard.getState();
  if (outName?.trim()) return withPdf(safeName(outName));
  return images.length === 0 ? "Images.pdf" : mergedName(images.map((i) => i.name.replace(/\.[^.]+$/, "")));
}

export async function saveImagesPdf(): Promise<void> {
  const { images, setup } = useImageBoard.getState();
  if (!images[0] || isBusy()) return;
  const path = await resolvePath(images[0].path, imagesPdfName(), false);
  if (path === null) return;
  const list = images.map(({ path: from, rotation }) => ({ path: from, rotation }));
  const result = await useJob.getState().run("images-to-pdf", IMAGES_ID, (jobId) => imagesToPdf(jobId, list, setup, path));
  if (result) void useStats.getState().record(images.length);
}
