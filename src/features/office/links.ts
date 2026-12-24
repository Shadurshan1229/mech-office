import { useUi } from "../../store/ui";

/** The app opens no web pages (ADR-002). An address in a document is copied, as in Preview. */
function copyAddress(address: string): void {
  if (!/^(https?|mailto):/i.test(address)) return;
  navigator.clipboard.writeText(address).then(
    () => useUi.getState().showTip(`Address copied: ${address}`),
    () => useUi.getState().showTip(`This link leads to ${address}`),
  );
}

/** Both ways in which the editors of Write and Deck open a link. */
export function catchLinks(): void {
  window.open = (address) => {
    copyAddress(String(address ?? ""));
    return null;
  };
  const onClick = (e: MouseEvent) => {
    const link = (e.target as Element).closest?.("a[href]");
    if (!link?.closest('.docx-editor, .deck, [class*="pptx-"]')) return;
    const address = link.getAttribute("href") ?? link.getAttributeNS("http://www.w3.org/1999/xlink", "href");
    if (!address || address.startsWith("#")) return;
    e.preventDefault();
    copyAddress(address);
  };
  window.addEventListener("click", onClick, true);
  window.addEventListener("auxclick", onClick, true);
}
