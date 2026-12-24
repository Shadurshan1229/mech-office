import { useEffect, type RefObject } from "react";
import { paintSlideshowSlide } from "@pptx-editor.dev/core/editor";
import type { usePptxEditor } from "@pptx-editor.dev/react";
import type { PrintPage } from "../office/pagesPdf";

export type Editor = NonNullable<ReturnType<typeof usePptxEditor>>;

const EMU_PER_POINT = 12700;

/** All slides that are not hidden, drawn as in the show. */
export function drawSlides(editor: Editor): PrintPage[] {
  editor.finishOpening();
  const { slides, slideWidth, slideHeight } = editor.snapshot();
  const size: PrintPage["size"] = [slideWidth / EMU_PER_POINT, slideHeight / EMU_PER_POINT];
  return slides.flatMap((slide) => {
    if (slide.hidden || !editor.session) return [];
    const element = paintSlideshowSlide(document, editor.session, slide.index);
    if (!element) return [];
    element.setAttribute("width", `${size[0]}pt`);
    element.setAttribute("height", `${size[1]}pt`);
    return [{ element, size }];
  });
}

/** The CSP ignores `style` attributes, but the editor writes some of its drawing that way. The same text set by a script is allowed. */
function apply(el: Element): void {
  const text = el.getAttribute("style");
  const { style } = el as HTMLElement | SVGElement;
  if (text && style.length === 0) style.cssText = text;
}

export function useDrawnStyles(root: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    if (!root.current) return;
    const all = (at: Element) => {
      if (at.hasAttribute("style")) apply(at);
      at.querySelectorAll("[style]").forEach(apply);
    };
    const watch = new MutationObserver((changes) => {
      for (const change of changes) {
        if (change.type === "attributes") apply(change.target as Element);
        else change.addedNodes.forEach((node) => node instanceof Element && all(node));
      }
    });
    all(root.current);
    watch.observe(root.current, { subtree: true, childList: true, attributes: true, attributeFilter: ["style"] });
    return () => watch.disconnect();
  }, [root]);
}
