import React from "react";
import ReactDOM from "react-dom/client";
import { CrashGuard } from "../../shell/CrashGuard";
import { applyInitialTheme } from "../../shell/theme";
import { useSettings } from "../../store/settings";
import "../../styles/globals.css";
import { PreviewApp } from "./PreviewApp";

applyInitialTheme();
void useSettings.getState().load();

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <CrashGuard>
      <PreviewApp />
    </CrashGuard>
  </React.StrictMode>,
);
