import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { applyInitialTheme } from "./shell/theme";
import { listenForThumbs } from "./store/documents";
import { listenForProgress } from "./store/job";
import { useRecent } from "./store/recent";
import { startSession } from "./store/session";
import { useSignatures } from "./store/signatures";
import { useStats } from "./store/stats";
import { checkOnStart } from "./store/updates";
import "./styles/globals.css";

applyInitialTheme();
listenForThumbs();
listenForProgress();
void useRecent.getState().load();
void startSession();
void checkOnStart();
void useStats.getState().load();
void useSignatures.getState().load();

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
