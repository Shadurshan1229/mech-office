import {
  FileDown,
  FileImage,
  Droplet,
  GitMerge,
  Image,
  Images,
  LayoutGrid,
  Lock,
  PenTool,
  Scissors,
  Shrink,
  Type,
  type LucideIcon,
} from "lucide-react";
import type { Tool } from "../../store/ui";

export type ToolId =
  | "merge"
  | "split"
  | "organize"
  | "extract-pages"
  | "compress"
  | "sign"
  | "edit"
  | "watermark"
  | "extract-images"
  | "images-to-pdf"
  | "pdf-to-images"
  | "protect";

export type ToolTileDef = { id: ToolId; name: string; blurb: string; key: string; icon: LucideIcon };
export type ToolGroup = { label: string; tools: ToolTileDef[] };

/** Tiles that work, and the workspace tool each one opens. The others arrive in later phases. */
export const TILE_TOOL: Partial<Record<ToolId, Tool>> = {
  merge: "merge",
  organize: "merge",
  compress: "compress",
  "extract-pages": "merge",
  split: "split",
};

/** Launcher tiles, per Figma "PDF / Launcher - Desktop". */
export const TOOL_GROUPS: ToolGroup[] = [
  {
    label: "ORGANIZE",
    tools: [
      { id: "merge", name: "Merge", blurb: "Join files into one PDF", key: "M", icon: GitMerge },
      { id: "split", name: "Split", blurb: "Cut by range or every N pages", key: "S", icon: Scissors },
      { id: "organize", name: "Organize", blurb: "Reorder, rotate, delete pages", key: "O", icon: LayoutGrid },
      { id: "extract-pages", name: "Extract pages", blurb: "Pull pages into a new file", key: "X", icon: FileDown },
    ],
  },
  {
    label: "OPTIMIZE · SIGN · EDIT",
    tools: [
      { id: "compress", name: "Compress", blurb: "Smaller file, still sharp", key: "C", icon: Shrink },
      { id: "sign", name: "Sign", blurb: "Place a saved signature", key: "G", icon: PenTool },
      { id: "edit", name: "Edit", blurb: "Add text, shapes, whiteout", key: "E", icon: Type },
      { id: "watermark", name: "Watermark", blurb: "Stamp text or logo", key: "W", icon: Droplet },
    ],
  },
  {
    label: "CONVERT · SECURE",
    tools: [
      { id: "extract-images", name: "Extract images", blurb: "Save every embedded image", key: "I", icon: Images },
      { id: "images-to-pdf", name: "Images to PDF", blurb: "JPG, PNG, HEIC to PDF", key: "P", icon: FileImage },
      { id: "pdf-to-images", name: "PDF to images", blurb: "Each page as PNG or JPG", key: "J", icon: Image },
      { id: "protect", name: "Protect", blurb: "Add or remove a password", key: "L", icon: Lock },
    ],
  },
];
