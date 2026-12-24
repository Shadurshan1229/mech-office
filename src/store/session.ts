import { readSession, writeSession } from "../lib/settingsFile";
import { EMPTY_SESSION, parseSession, type Session } from "../types/session";
import { useDocuments } from "./documents";
import { activeMarkdown, restoreMarkdown, useMarkdown } from "./markdown";
import { restoreOffice } from "./office";
import { useSettings } from "./settings";
import { useUi } from "./ui";

/** The tabs as they are now. Nothing while "Reopen last files" is off. */
function current(): Session {
  if (!useSettings.getState().settings.reopenLastFiles) return EMPTY_SESSION;
  const { docs, activeId } = useDocuments.getState();
  const tabs = docs.filter((d) => !d.hidden);
  const { screen } = useUi.getState();
  const front = screen === "workspace" ? tabs.find((d) => d.docId === activeId) : screen === "markdown" ? activeMarkdown() : undefined;
  return {
    paths: tabs.map((d) => d.path),
    markdown: useMarkdown.getState().docs.flatMap((d) => d.path ?? []),
    active: front?.path ?? null,
  };
}

/** Writes the session whenever the tabs change. */
function remember(): void {
  let written = "";
  const save = () => {
    const session = current();
    const text = JSON.stringify(session);
    if (text === written) return;
    written = text;
    writeSession(session).catch(() => {
      /* the next change tries again */
    });
  };
  save();
  useDocuments.subscribe(save);
  useMarkdown.subscribe(save);
  useUi.subscribe(save);
  useSettings.subscribe(save);
}

async function restore(): Promise<void> {
  await useSettings.getState().load();
  const reopen = useSettings.getState().settings.reopenLastFiles;
  const { paths, markdown, active } = reopen ? parseSession(await readSession().catch(() => null)) : EMPTY_SESSION;
  // Unsaved text comes back even when the files do not.
  await Promise.all([useDocuments.getState().restore(paths, active), restoreMarkdown(markdown)]);
  const { docs, activate } = useMarkdown.getState();
  const front = docs.find((d) => d.path !== null && d.path === active);
  if (front && useUi.getState().screen === "home") activate(front.id);
  await restoreOffice();
  remember();
}

let started: Promise<void> | null = null;

/** Loads the settings and opens the last tabs. Safe to call more than once: it happens once. */
export const startSession = (): Promise<void> => (started ??= restore());
