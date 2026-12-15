import { readSession, writeSession } from "../lib/settingsFile";
import { EMPTY_SESSION, parseSession, type Session } from "../types/session";
import { useDocuments } from "./documents";
import { useSettings } from "./settings";
import { useUi } from "./ui";

/** The tabs as they are now. Nothing while "Reopen last files" is off. */
function current(): Session {
  if (!useSettings.getState().settings.reopenLastFiles) return EMPTY_SESSION;
  const { docs, activeId } = useDocuments.getState();
  const tabs = docs.filter((d) => !d.hidden);
  const front = useUi.getState().screen === "workspace" ? tabs.find((d) => d.docId === activeId) : undefined;
  return { paths: tabs.map((d) => d.path), active: front?.path ?? null };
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
  useUi.subscribe(save);
  useSettings.subscribe(save);
}

async function restore(): Promise<void> {
  await useSettings.getState().load();
  if (useSettings.getState().settings.reopenLastFiles) {
    const { paths, active } = parseSession(await readSession().catch(() => null));
    await useDocuments.getState().restore(paths, active);
  }
  remember();
}

let started: Promise<void> | null = null;

/** Loads the settings and opens the last tabs. Safe to call more than once: it happens once. */
export const startSession = (): Promise<void> => (started ??= restore());
