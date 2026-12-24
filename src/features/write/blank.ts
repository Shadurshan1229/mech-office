import JSZip from "jszip";
import { blankDocumentBytes } from "@docx-editor.dev/core/editor";

/** An empty document on A4. The editor's own one is on US Letter. */
export async function blankDocument(): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(blankDocumentBytes());
  const path = "word/document.xml";
  const text = await zip.file(path)!.async("string");
  zip.file(path, text.replace(/<w:pgSz [^>]*>/, '<w:pgSz w:w="11906" w:h="16838"/>'));
  return zip.generateAsync({ type: "uint8array" });
}
