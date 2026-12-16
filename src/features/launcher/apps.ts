import { Eye, FileSpreadsheet, FileText, Monitor, NotebookPen, Type, type LucideIcon } from "lucide-react";
import { pickAndPreview } from "../../shell/openFiles";
import { MOD_LABEL } from "../../shell/platform";
import { useUi } from "../../store/ui";

export type SuiteApp = { name: string; blurb: string; icon: LucideIcon; tag: string; open?: () => void };

/** The apps of the suite. Notes, Write, Grid and Deck are entries only (ADR-005). */
export const APPS: SuiteApp[] = [
  {
    name: "PDF",
    blurb: "Merge, split, compress, sign and convert",
    icon: FileText,
    tag: `${MOD_LABEL} 2`,
    open: () => useUi.getState().setScreen("launcher"),
  },
  {
    name: "Preview",
    blurb: "PowerPoint, Excel, Markdown and code",
    icon: Eye,
    tag: `${MOD_LABEL} 3`,
    open: () => void pickAndPreview(),
  },
  { name: "Notes", blurb: "Notes and meeting minutes", icon: NotebookPen, tag: "NEXT" },
  { name: "Write", blurb: "Documents", icon: Type, tag: "SOON" },
  { name: "Grid", blurb: "Spreadsheets", icon: FileSpreadsheet, tag: "SOON" },
  { name: "Deck", blurb: "Presentations", icon: Monitor, tag: "SOON" },
];
