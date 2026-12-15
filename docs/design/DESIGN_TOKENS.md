# MECH Office - Design Tokens

Last updated: 2026-12-14

Source of truth: Figma "MECH Design Factory" variables (ADR-006).
Generated file: `design-system/tokens.css` -> copy to `src/styles/tokens.css`.

Figma designs:
- V1 screens: https://www.figma.com/design/ZDoAKLT82Bh30NrMCtd8Xb/MECH-Design-Factory?node-id=127-574
- Modals, states, Split, Settings: https://www.figma.com/design/ZDoAKLT82Bh30NrMCtd8Xb/MECH-Design-Factory?node-id=135-2379
- Components (title bar, status bar, tool tile, page thumb): page "T · MECH Office", section "PDF · Components"

---

## Theme switching

`<html data-theme="light|dark">`. System mode listens to `prefers-color-scheme`. Only colour tokens change between modes; spacing and type are shared.

## Token names

CSS variables mirror the Figma names with `/` -> `-`:
`bg/raised` -> `--bg-raised`, `text/muted` -> `--text-muted`, `border/signal` -> `--border-signal`, `space/4` -> `--space-4`.

Text styles are classes: `display/sm` -> `.t-display-sm`, `mono/caps` -> `.t-mono-caps`.

---

## Project-specific usage

| Element | Token |
|---|---|
| Window / panels | `--bg-base` |
| Canvas behind pages | `--bg-raised` |
| Active tool, selected thumb, selected preset | fill `--bg-signal-subtle` + 1px `--border-signal` (full border, never one side) |
| Active tab, active nav row | fill `--bg-raised` + 1px `--border-default` |
| Primary action per screen | Signal button (`--bg-signal`), exactly one per screen |
| Floating selection bar, inverse chips | `--bg-inverse` + `--text-inverse` |
| "Done" message after every job | `--bg-inverse` + `--data-positive` check, beside the action button, 6 s (`src/shell/DoneToast.tsx`) |
| Modal backdrop | `--bg-scrim` |
| Success result | `--bg-success-subtle` + `--border-success` |
| PDF page | `#FFFFFF` + 1px `--border-default`, forced light |

## Typography

Uses MECH DS standard: Space Grotesk (UI), Poppins (body), JetBrains Mono (data, paths, sizes, caps labels). Bundled locally.

Settings (Figma 136:3162): only General is drawn there. The other six pages use the same groups and rows. Segmented controls follow the selected rule above, not the dark fill in that frame.

Small text (decided by Ajai, 2026-12-15, differs from Figma): `--text-muted` is too faint at 11 px (contrast 3.6 in light, 4.4 in dark). Use `--text-secondary` for anything that has to be read, and keep muted for placeholders and missing files.

- Section heading in an inspector: `.t-mono-caps` in `--text-primary`, with a full-width 1px line above it
- Field label inside a section: `.t-label-lg`, normal case, `--text-secondary`

## Hard rules
- Zero radius everywhere except toggle track
- No shadows
- No one-side accent borders (no left-bar active indicators)
- Icons: Lucide, 1.5 stroke, square caps, 16 px in dense UI, 18 px in the tool rail
- All numbers (sizes, pages, DPI, percentages, times) in JetBrains Mono
