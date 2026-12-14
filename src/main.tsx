import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { applyInitialTheme } from "./shell/theme";
import { useSettings } from "./store/settings";
import "./styles/globals.css";

applyInitialTheme();
void useSettings.getState().load();

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
