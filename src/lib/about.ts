/** Must match scripts/setup-pdfium.mjs. */
export const PDFIUM_VERSION = "160.0.8179";

/** Shown next to the version number until 1.0. */
export const STAGE = "BETA";

/** "0.4.1 BETA". A test version already says what it is: "0.5.0-beta.1". */
export const versionLabel = (version: string): string => (version.includes("-") ? version : `${version} ${STAGE}`);
