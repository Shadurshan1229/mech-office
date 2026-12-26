import { useUi } from "../../store/ui";

/** Every way in which the editors of Write and Deck open a link. The user is asked first (ADR-022). */
export function catchLinks(): void {
  window.open = (address) => {
    useUi.getState().askLink(String(address ?? ""));
    return null;
  };
  // The show of Deck clicks a link that is not part of the page, so no listener hears of it.
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (this.target !== "_blank" || !useUi.getState().askLink(this.href)) click.call(this);
  };
  // The show takes every key. While the question is open, keys belong to the question.
  window.addEventListener("keydown", (e) => useUi.getState().link !== null && e.stopImmediatePropagation(), true);
  const onClick = (e: MouseEvent) => {
    const link = (e.target as Element).closest?.("a[href]");
    if (!link?.closest('.docx-editor, .deck, [class*="pptx-"]')) return;
    const address = link.getAttribute("href") ?? link.getAttributeNS("http://www.w3.org/1999/xlink", "href");
    if (!address || address.startsWith("#")) return;
    e.preventDefault();
    useUi.getState().askLink(address);
  };
  window.addEventListener("click", onClick, true);
  window.addEventListener("auxclick", onClick, true);
}
