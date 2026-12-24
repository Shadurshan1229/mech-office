import { askToSave } from "../lib/ask";
import { dirtyDocs, finishMarkdown, useMarkdown } from "./markdown";
import { finishOffice, unsavedOffice, useOffice } from "./office";

/** Asks about unsaved documents before the window closes. False if it has to stay open. */
export async function settle(): Promise<boolean> {
  const texts = dirtyDocs();
  const office = unsavedOffice();
  const all = [...texts, ...office];
  if (all.length > 0) {
    const what = all.length === 1 ? `${all[0]!.name} has` : `${all.length} documents have`;
    const answer = await askToSave("Close MECH Office?", `${what} changes that are not saved.`);
    if (answer === "cancel") return false;
    if (answer === "save") {
      for (const doc of texts) if (!(await useMarkdown.getState().save(doc.id))) return false;
      for (const doc of office) {
        // One from the last session that was not shown yet has no editor. It keeps its draft.
        if (!doc.live) return useOffice.getState().activate(doc.id), false;
        if (!(await useOffice.getState().save(doc.id))) return false;
      }
    }
  }
  await finishMarkdown();
  await finishOffice();
  return true;
}
