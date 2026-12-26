/**
 * The address as a browser reads it, if it is one that may be opened: a web page or a mail.
 * Letters that only look like others come out as "xn--". Rust checks again (`engine/links.rs`).
 */
export function webAddress(address: string): string | null {
  try {
    const url = new URL(address);
    return ["http:", "https:", "mailto:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null; // a file next to the document, or no address at all
  }
}

/** Shown while the mouse is on a link in a document. */
export const linkHint = (address: string): string =>
  webAddress(address) ? address : `${address}\nClick to copy the address`;
