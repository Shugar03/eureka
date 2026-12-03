import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { PomodoroProvider } from "./components/pomodoro/PomodoroContext";
import { applyTheme, loadTheme } from "./lib/theme";
import { DemoBadge } from "./components/DemoBadge";
import { watchTitlebar } from "./lib/titlebar";

// Before the first paint, so there is no light flash.
applyTheme(loadTheme());
// AC-207: room for Eureka's own title bar on Windows (and its buttons in Spanish).
watchTitlebar();

// With native file interception disabled, WebView2 would otherwise navigate
// away from the app on a file or link dropped outside a composer.
for (const event of ["dragover", "drop"] as const) {
  window.addEventListener(event, e => {
    if (e.target instanceof HTMLInputElement && e.target.type === "file") return;
    if (e.dataTransfer?.types.some(t => t === "Files" || t === "text/uri-list")) e.preventDefault();
  });
}

function render(demo = false) {
  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>
      <PomodoroProvider>
        <App />
        {demo && <DemoBadge />}
      </PomodoroProvider>
    </React.StrictMode>,
  );
}

// `vite --mode e2e`: run in a plain browser against the scripted fake backend.
if (import.meta.env.MODE === "e2e") {
  import("./e2e/mockBackend").then((m) => {
    m.install();
    render(true);
  });
} else {
  render();
}
