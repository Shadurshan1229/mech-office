/**
 * Stands in for `@docx-editor.dev/fonts` (vite.config.ts). The PowerPoint editor would load 11 MB of font files from
 * addresses, which the CSP blocks. Text uses the fonts of the computer instead.
 */
export const FONT_ASSET_ROOT = new URL(import.meta.url);
export const loadDefaultFonts = async () => ({ sources: [], failures: [] });
