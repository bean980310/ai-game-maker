import { createRoot } from "react-dom/client";
import App from "./App";
import { logDiagnostic } from "./lib/diagnostics";
import { applyPreferences, loadPreferences } from "./lib/preferences";
import "./styles.css";

applyPreferences(loadPreferences());

window.addEventListener("error", (event) => {
  logDiagnostic(
    "error",
    event.message || "uncaught error",
    `${event.filename}:${event.lineno}:${event.colno}`,
  );
});

window.addEventListener("unhandledrejection", (event) => {
  const reason = event.reason;
  logDiagnostic(
    "error",
    reason instanceof Error ? reason.message : String(reason),
    reason instanceof Error ? reason.stack : undefined,
  );
});

const container = document.getElementById("root");
if (!container) {
  throw new Error("#root element not found");
}

createRoot(container).render(<App />);
