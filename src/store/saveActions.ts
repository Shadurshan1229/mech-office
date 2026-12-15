import { open, save } from "@tauri-apps/plugin-dialog";
import { compressPdf, splitPdf, writePagePlan } from "../lib/engine";
import type { CompressOptions } from "../lib/compress";
import { flatten, type PlanPage } from "../lib/pagePlan";
import { folderOf, joinPath, mergedName, partName, safeName, stem, toolName, withPdf } from "../lib/outputName";
import { everyN, type Range } from "../lib/splitRanges";
import { useBoards, type Board, type SplitPlan } from "./boards";
import { useDocuments } from "./documents";
import { useJob, type JobTool } from "./job";
import { useSettings } from "./settings";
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
  const { saveLocation } = useSettings.getState().settings;
  let folder: string | null = folderOf(doc.path);
  if (saveLocation === "ask") {
    const start = folder;
    folder = await showDialog(() => open({ directory: true, defaultPath: start }));
  } else if (saveLocation !== "next-to-original") {
    folder = saveLocation;
  }
  if (folder === null) return;
  const outDir = folder;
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
