import { ask } from "@tauri-apps/plugin-dialog";
import type { Signature } from "../../../../lib/engine";
import { useSignatures } from "../../../../store/signatures";

/** Asks, then deletes a saved signature from this device. */
export async function confirmRemove(signature: Signature): Promise<void> {
  const sure = await ask("PDFs you already signed keep it. It is taken off pages that are not saved yet.", {
    title: `Delete ${signature.name}?`,
    kind: "warning",
    okLabel: "Delete signature",
    cancelLabel: "Keep",
  }).catch(() => false);
  if (sure) await useSignatures.getState().remove(signature.id);
}
