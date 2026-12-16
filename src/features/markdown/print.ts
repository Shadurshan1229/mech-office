import { invoke } from "@tauri-apps/api/core";
import "../../styles/globals.css";
import "../preview/document.css";
import "./print.css";

/** The hidden page that print.rs turns into a PDF. */
async function show(): Promise<void> {
  const content = await invoke<{ title: string; html: string } | null>("print_content");
  if (!content) return;
  document.title = content.title;
  const page = document.querySelector("article")!;
  page.innerHTML = content.html;
  // A picture that cannot be read must not stop the rest.
  await Promise.allSettled([...page.querySelectorAll("img")].map((image) => image.decode()));
  await document.fonts.ready;
  await invoke("print_ready");
}

void show();
