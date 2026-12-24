/** Usually there, on Windows and on a Mac. The editors add the ones that the document uses. */
export const FONTS = ["Arial", "Calibri", "Cambria", "Courier New", "Georgia", "Helvetica", "Segoe UI", "Tahoma", "Times New Roman", "Trebuchet MS", "Verdana"];

/** The current value must be in the list, or it would show as something else. */
export const withValue = <T extends string | number>(list: readonly T[], value: T | null) =>
  [...new Set(value === null ? list : [...list, value])].sort((a, b) => (typeof a === "number" ? a - (b as number) : String(a).localeCompare(String(b))));
