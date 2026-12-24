import { isUnsaved, type OfficeDoc } from "../../store/office";

const APP_NAME = { write: "MECH WRITE", grid: "MECH GRID", deck: "MECH DECK" };

/** Title and status bar of a document in Write, Grid or Deck (Figma 77:985). */
export function officeFrame(doc: OfficeDoc) {
  const time = doc.savedAt?.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const saved = isUnsaved(doc) ? "NOT SAVED" : time ? `SAVED TO DISK ${time}` : doc.copy ? "SAVED" : doc.source ? "NO CHANGES" : "NEW DOCUMENT";
  return {
    title: `${doc.name}  -  ${APP_NAME[doc.app]}`,
    status: {
      path: doc.copy ?? doc.source ?? "NOT A FILE YET",
      meta: doc.meta,
      right: [saved, doc.right].filter(Boolean).join("   ·   "),
    },
  };
}
