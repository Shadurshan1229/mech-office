import { invoke } from "@tauri-apps/api/core";
import type { JobResult } from "./engine";

/** Typed wrappers over the commands of Write, Grid and Deck (src-tauri/src/office.rs). */

export type OfficeApp = "write" | "grid" | "deck";
/** `path` can differ from the requested one when that name was taken. */
export type SavedFile = { path: string; stamp: string; sizeBytes: number };

export const openOffice = async (path: string) => new Uint8Array(await invoke<ArrayBuffer>("open_office", { path }));

/** `expected` is the stamp of a file that this app made. Without it, a new file is made. */
export const saveOffice = (path: string, bytes: Uint8Array, expected: string | null) =>
  invoke<SavedFile>("save_office", bytes, {
    headers: { "out-path": encodeURIComponent(path), ...(expected === null ? {} : { expected }) },
  });

export const exportOffice = (jobId: string, outPath: string, bytes: Uint8Array) =>
  invoke<JobResult>("export_office", bytes, { headers: { "job-id": jobId, "out-path": encodeURIComponent(outPath) } });

export const writeOfficeDraft = (id: string, bytes: Uint8Array) => invoke<void>("write_office_draft", bytes, { headers: { id } });
export const readOfficeDraft = async (id: string) => new Uint8Array(await invoke<ArrayBuffer>("read_office_draft", { id }));
/** Removes the drafts of all other documents. */
export const keepOfficeDrafts = (ids: string[]) => invoke<void>("keep_office_drafts", { ids });

/** A stamp is "time-size" (markdown.rs). */
export const sizeOfStamp = (stamp: string): number => Number(stamp.split("-")[1]) || 0;

const splitName = (name: string): [string, string] => {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? [name.slice(0, dot), name.slice(dot + 1)] : [name, ""];
};

/** What a document of this app is saved as. Macros and templates keep their type, because their content demands it. */
export function savedExtension(app: OfficeApp, name: string): string {
  const ending = splitName(name)[1].toLowerCase();
  if (app === "grid") return "xlsx";
  if (app === "write") return ["docm", "dotx"].includes(ending) ? ending : "docx";
  return ["pptm", "ppsx"].includes(ending) ? ending : "pptx";
}

/** "Report.docx" becomes "Report - edited.docx". A copy of a copy keeps the name, and Rust adds the number. */
export function copyName(app: OfficeApp, name: string, suffix: string): string {
  const mark = suffix.replaceAll("{tool}", "edited");
  const stem = splitName(name)[0].replace(/ \(\d+\)$/, (n) => (splitName(name)[0].slice(0, -n.length).endsWith(mark) ? "" : n));
  return `${stem.endsWith(mark) ? stem : stem + mark}.${savedExtension(app, name)}`;
}
