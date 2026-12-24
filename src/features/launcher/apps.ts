import { Eye, FileSpreadsheet, FileText, Monitor, SquarePen, Type, type LucideIcon } from "lucide-react";
import { pickAndPreview } from "../../shell/openFiles";
import { MOD_LABEL } from "../../shell/platform";
import { showMarkdown } from "../../store/markdown";
import { showOffice } from "../../store/office";
import { useUi } from "../../store/ui";

export type SuiteApp = { name: string; blurb: string; icon: LucideIcon; tag: string; open?: () => void };

/** The apps of the suite. */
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
  { name: "Write", blurb: "Documents, for Word files too", icon: Type, tag: `${MOD_LABEL} 5`, open: () => showOffice("write") },
  { name: "Grid", blurb: "Spreadsheets, for Excel files too", icon: FileSpreadsheet, tag: `${MOD_LABEL} 6`, open: () => showOffice("grid") },
  { name: "Deck", blurb: "Presentations, for PowerPoint files too", icon: Monitor, tag: `${MOD_LABEL} 7`, open: () => showOffice("deck") },
];
