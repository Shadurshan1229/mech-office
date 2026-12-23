import { Eye, FileSpreadsheet, FileText, Monitor, SquarePen, Type, type LucideIcon } from "lucide-react";
import { pickAndPreview } from "../../shell/openFiles";
import { MOD_LABEL } from "../../shell/platform";
import { showMarkdown } from "../../store/markdown";
import { useUi } from "../../store/ui";

export type SuiteApp = { name: string; blurb: string; icon: LucideIcon; tag: string; open?: () => void };

/** The apps of the suite. Write, Grid and Deck are entries only (ADR-005). */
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
    blurb: "Word, PowerPoint, Excel, Markdown and code",
    icon: Eye,
    tag: `${MOD_LABEL} 3`,
    open: () => void pickAndPreview(),
  },
  {
    name: "Markdown",
    blurb: "Write, then save as PDF, Word or HTML",
    icon: SquarePen,
    tag: `${MOD_LABEL} 4`,
    open: showMarkdown,
  },
  { name: "Write", blurb: "Documents", icon: Type, tag: "SOON" },
  { name: "Grid", blurb: "Spreadsheets", icon: FileSpreadsheet, tag: "SOON" },
  { name: "Deck", blurb: "Presentations", icon: Monitor, tag: "SOON" },
];
