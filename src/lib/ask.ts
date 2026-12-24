import { message } from "@tauri-apps/plugin-dialog";

/** "Save", "Don't save" or keep it open. */
export async function askToSave(title: string, text: string): Promise<"save" | "discard" | "cancel"> {
  const buttons = { yes: "Save", no: "Don't save", cancel: "Cancel" };
  const answer = await message(text, { title, kind: "warning", buttons }).catch(() => "Cancel");
  return answer === "Save" || answer === "Yes" ? "save" : answer === "Don't save" || answer === "No" ? "discard" : "cancel";
}
