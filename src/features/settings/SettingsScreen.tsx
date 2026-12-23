import type { ReactNode } from "react";
import { resolveResource } from "@tauri-apps/api/path";
import { Info, Keyboard, PenTool, Settings, Shield, SlidersHorizontal, Sun, type LucideIcon } from "lucide-react";
import { Button } from "../../components/Button";
import { Icon } from "../../components/Icon";
import { PDFIUM_VERSION, versionLabel } from "../../lib/about";
import { revealFile } from "../../store/saveActions";
import { useUi, type SettingsPage } from "../../store/ui";
import { useAppFolder, useAppVersion } from "../../lib/appInfo";
import { Group, Row } from "./parts";
import {
  DensityRow,
  NetworkRow,
  OpenFilesRow,
  PresetRow,
  RecentLimitRow,
  RecentRow,
  ReopenRow,
  SaveLocationRow,
  SuffixRow,
  TestVersionsRow,
  ThemeRow,
  UpdateCheckRow,
  VersionRow,
} from "./rows";
import { ShortcutsPage } from "./ShortcutsPage";
import { SignaturesPage } from "./SignaturesPage";

const Appearance = () => (
  <Group label="APPEARANCE">
    <ThemeRow />
    <DensityRow />
  </Group>
);

const General = () => (
  <>
    <Appearance />
    <Group label="FILES">
      <SaveLocationRow />
      <SuffixRow />
      <OpenFilesRow />
      <ReopenRow />
    </Group>
    <Group label="PRIVACY">
      <NetworkRow />
      <UpdateCheckRow />
      <RecentRow />
    </Group>
  </>
);

const Defaults = () => (
  <>
    <Group label="COMPRESS">
      <PresetRow />
    </Group>
    <Group label="NEW FILES">
      <SaveLocationRow />
      <SuffixRow />
    </Group>
  </>
);

function Privacy() {
  const folder = useAppFolder();
  return (
    <>
      <Group label="PRIVACY">
        <NetworkRow />
        <UpdateCheckRow />
        <RecentRow />
        <RecentLimitRow />
      </Group>
      <Group label="STORAGE">
        <Row title="Settings and signatures" hint={folder}>
          <Button variant="secondary" disabled={!folder} onClick={() => folder && revealFile(folder)}>
            Show folder
          </Button>
        </Row>
        <Row title="Page previews" hint="Kept in the temporary folder while a PDF is open, and deleted when you close MECH Office." />
      </Group>
    </>
  );
}

function About() {
  const version = useAppVersion();
  const licences = () => void resolveResource("licenses/THIRD-PARTY-NOTICES.txt").then(revealFile, () => {});
  const value = (text: string) => <span className="t-mono-sm text-text-primary">{text}</span>;
  return (
    <>
      <Group label="MECH OFFICE">
        <VersionRow version={version} />
        <TestVersionsRow />
        <Row title="PDF engine" hint="Opens, draws and checks every PDF on this device.">
          {value(`PDFium ${PDFIUM_VERSION}`)}
        </Row>
      </Group>
      <Group label="LICENCES">
        <Row title="MECH Office" hint="Open source under the MIT licence. The MECH name and logo are not part of it." />
        <Row title="PDFium and other libraries" hint="Open source, under MIT, Apache, BSD and similar licences.">
          <Button variant="secondary" onClick={licences}>
            Show folder
          </Button>
        </Row>
      </Group>
    </>
  );
}

const PAGES: { id: SettingsPage; name: string; icon: LucideIcon; content: () => ReactNode }[] = [
  { id: "general", name: "General", icon: Settings, content: General },
  { id: "appearance", name: "Appearance", icon: Sun, content: Appearance },
  { id: "signatures", name: "Signatures", icon: PenTool, content: SignaturesPage },
  { id: "defaults", name: "Defaults", icon: SlidersHorizontal, content: Defaults },
  { id: "shortcuts", name: "Shortcuts", icon: Keyboard, content: ShortcutsPage },
  { id: "privacy", name: "Privacy & storage", icon: Shield, content: Privacy },
  { id: "about", name: "About", icon: Info, content: About },
];

/** Office / Settings - Desktop (Figma 136:3162). Every change is saved at once. */
export function SettingsScreen() {
  const active = useUi((s) => s.settingsPage);
  const setPage = useUi((s) => s.setSettingsPage);
  const version = useAppVersion();
  const page = PAGES.find((p) => p.id === active)!;
  const Content = page.content;
  return (
    <div className="flex min-h-0 min-w-0 flex-1 gap-px bg-border-default">
      <nav aria-label="Settings" className="flex w-60 shrink-0 flex-col gap-1 overflow-y-auto bg-bg-base px-3 py-4">
        <p className="t-mono-caps pb-3 text-text-secondary">SETTINGS</p>
        {PAGES.map(({ id, name, icon }) => {
          const selected = id === active;
          return (
            <button
              key={id}
              type="button"
              aria-current={selected ? "page" : undefined}
              onClick={() => setPage(id)}
              className={`flex shrink-0 items-center gap-2.5 border px-2.5 py-2 text-left transition-colors duration-150 ${
                selected ? "border-border-default bg-bg-raised" : "border-transparent hover:bg-bg-hover"
              }`}
            >
              <Icon icon={icon} className={selected ? "text-icon-active" : "text-icon-default"} />
              <span className={`t-label-md ${selected ? "text-text-primary" : "text-text-secondary"}`}>{name}</span>
            </button>
          );
        })}
      </nav>
      {/* The key starts every page at its top. */}
      <div key={active} className="flex min-w-0 flex-1 flex-col gap-7 overflow-y-auto bg-bg-raised px-12 py-8">
        <header className="flex shrink-0 flex-col gap-1.5">
          <p className="t-mono-caps m-0 text-text-signal">MECH OFFICE{version && ` · ${versionLabel(version)}`}</p>
          <h1 className="t-display-lg m-0 text-text-primary">{page.name}</h1>
        </header>
        <Content />
      </div>
    </div>
  );
}
