import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { applyInitialTheme } from "./shell/theme";
import { listenForThumbs } from "./store/documents";
import { listenForProgress } from "./store/job";
import { useRecent } from "./store/recent";
import { useSettings } from "./store/settings";
import { useSignatures } from "./store/signatures";
import { useStats } from "./store/stats";
import "./styles/globals.css";

applyInitialTheme();
listenForThumbs();
listenForProgress();
void useSettings.getState().load();
void useRecent.getState().load();
void useStats.getState().load();
void useSignatures.getState().load();

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
