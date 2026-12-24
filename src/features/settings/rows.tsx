import { Badge } from "../../components/Badge";
import { Button } from "../../components/Button";
import { Checkbox } from "../../components/Checkbox";
import { Segmented } from "../../components/Segmented";
import { Select } from "../../components/Select";
import { PRESETS, type PresetId } from "../../lib/compress";
import { fileName } from "../../lib/format";
import { toolName } from "../../lib/outputName";
import { versionLabel } from "../../lib/about";
import { IS_MAC } from "../../shell/platform";
import { useRecent } from "../../store/recent";
import { pickFolder } from "../../store/saveActions";
import { useSettings } from "../../store/settings";
import { useUpdates } from "../../store/updates";
import type { Settings } from "../../types/settings";
import { Row } from "./parts";

const useSetting = <K extends keyof Settings>(key: K) =>
  [useSettings((s) => s.settings[key]), (value: Settings[K]) => void useSettings.getState().update(key, value)] as const;

export function ThemeRow() {
  const [theme, setTheme] = useSetting("theme");
  return (
    <Row title="Theme" hint="Follow the OS or pin one look.">
      <Segmented
        label="Theme"
        value={theme}
        options={[
          { value: "light", label: "Light" },
          { value: "dark", label: "Dark" },
          { value: "system", label: "System" },
        ]}
        onChange={setTheme}
      />
    </Row>
  );
}

export function DensityRow() {
  const [density, setDensity] = useSetting("density");
  return (
    <Row title="Density" hint="Compact fits more pages in the side panel.">
      <Segmented
        label="Density"
        value={density}
        options={[
          { value: "comfortable", label: "Comfortable" },
          { value: "compact", label: "Compact" },
        ]}
        onChange={setDensity}
      />
    </Row>
  );
}

const CHOOSE = "choose";

export function SaveLocationRow() {
  const [location, setLocation] = useSetting("saveLocation");
  const folder = location === "next-to-original" || location === "ask" ? null : location;
  const change = async (value: string) => {
    if (value !== CHOOSE) return setLocation(value);
    const picked = await pickFolder(folder ?? undefined);
    if (picked !== null) setLocation(picked);
  };
  return (
    <Row title="Save results to" hint={folder ?? "Where finished files go by default."}>
      <Select
        label="Save results to"
        value={location}
        options={[
          { value: "next-to-original", label: "Next to the original" },
          { value: "ask", label: "Ask every time" },
          ...(folder ? [{ value: folder, label: fileName(folder) }] : []),
          { value: CHOOSE, label: folder ? "Choose another folder..." : "Choose a folder..." },
        ]}
        onChange={(value) => void change(value)}
        className="w-55"
      />
    </Row>
  );
}

const SUFFIXES = [" - {tool}", "-{tool}", "_{tool}", " ({tool})"];

export function SuffixRow() {
  const [suffix, setSuffix] = useSetting("nameSuffix");
  const options = SUFFIXES.includes(suffix) ? SUFFIXES : [suffix, ...SUFFIXES];
  return (
    <Row title="Name suffix" hint={`Added before .pdf, as in "${toolName("Report", suffix, "compressed")}". Originals are never overwritten.`}>
      <Select
        label="Name suffix"
        value={suffix}
        options={options.map((value) => ({ value, label: value.trim() || "None" }))}
        onChange={setSuffix}
        className="w-55"
      />
    </Row>
  );
}

export function OpenFilesRow() {
  const [target, setTarget] = useSetting("openFilesIn");
  return (
    <Row
      title={IS_MAC ? "Files opened from Finder" : "Files opened from Explorer"}
      hint="PDFs, images, Markdown and Office files. Code always opens in Preview."
    >
      <Segmented
        label="Files opened from outside"
        value={target}
        options={[
          { value: "preview", label: "Preview" },
          { value: "office", label: "MECH Office" },
        ]}
        onChange={setTarget}
      />
    </Row>
  );
}

export function ReopenRow() {
  const [reopen, setReopen] = useSetting("reopenLastFiles");
  return (
    <Row title="Reopen last files on start" hint="Restores tabs from your last session.">
      <Checkbox label="Reopen last files on start" hideLabel checked={reopen} onChange={setReopen} />
    </Row>
  );
}

export function PresetRow() {
  const [preset, setPreset] = useSetting("compressPreset");
  return (
    <Row title="Compress preset" hint={`Selected when you open Compress. ${PRESETS.find((p) => p.id === preset)!.hint}.`}>
      <Segmented<PresetId>
        label="Compress preset"
        value={preset}
        options={PRESETS.map((p) => ({ value: p.id, label: p.name }))}
        onChange={setPreset}
      />
    </Row>
  );
}

export function NetworkRow() {
  return (
    <Row title="Your files" hint="Every tool runs on this device. No uploads, no accounts, no tracking.">
      <Badge tone="success" dot="positive">
        NEVER UPLOADED
      </Badge>
    </Row>
  );
}

export function UpdateCheckRow() {
  const [check, setCheck] = useSetting("checkForUpdates");
  return (
    <Row
      title="Check for updates on start"
      hint="Asks GitHub for the latest version number. GitHub sees your IP address, as with any website. Nothing else goes online."
    >
      <Checkbox label="Check for updates on start" hideLabel checked={check} onChange={setCheck} />
    </Row>
  );
}

export function VersionRow({ version }: { version: string | null }) {
  const { status, version: newer, check, setOpen } = useUpdates();
  const hint = {
    idle: "Checks only when you ask, or on start if that is on in Privacy & storage.",
    checking: "Looking for a newer version.",
    latest: "This is the latest version.",
    available: `Version ${newer} is available.`,
    installing: "Installing the update. The app restarts by itself.",
  }[status];
  const busy = status === "checking" || status === "installing";
  return (
    <Row title={`Version ${version ? versionLabel(version).toLowerCase() : "-"}`} hint={hint}>
      <Button variant="secondary" disabled={busy} onClick={() => void (status === "available" ? setOpen(true) : check())}>
        {status === "available" || status === "installing" ? "See what is new" : "Check for updates"}
      </Button>
    </Row>
  );
}

export function TestVersionsRow() {
  const [wanted, setWanted] = useSetting("testVersions");
  return (
    <Row title="Get test versions" hint="Offers versions before they are finished, which can have faults. If you switch this off, you keep the one you have until a newer finished one is out.">
      <Checkbox
        label="Get test versions"
        hideLabel
        checked={wanted}
        onChange={(on) => {
          setWanted(on);
          useUpdates.getState().forget();
        }}
      />
    </Row>
  );
}

export function RecentRow() {
  const count = useRecent((s) => s.files.length);
  return (
    <Row title="Recent files" hint="Kept locally so you can jump back in.">
      <span className="t-mono-caps text-text-secondary">
        {count} {count === 1 ? "FILE" : "FILES"}
      </span>
      <Button variant="secondary" disabled={count === 0} onClick={() => void useRecent.getState().clear()}>
        Clear now
      </Button>
    </Row>
  );
}

const LIMITS = [5, 10, 20, 50, 100];

export function RecentLimitRow() {
  const [limit, setLimit] = useSetting("recentLimit");
  const options = LIMITS.includes(limit) ? LIMITS : [...LIMITS, limit].sort((a, b) => a - b);
  return (
    <Row title="Length of the recent list" hint="Older files drop off the list. The files themselves are never touched.">
      <Select
        label="Length of the recent list"
        value={limit}
        options={options.map((n) => ({ value: n, label: `${n} files` }))}
        onChange={(n) => {
          setLimit(n);
          void useRecent.getState().trim(n);
        }}
        className="w-55"
      />
    </Row>
  );
}
