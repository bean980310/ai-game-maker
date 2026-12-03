import { ErrorBoundary } from "./components/ErrorBoundary";
import { EditorShell } from "./editor/EditorShell";

export default function App() {
  return (
    <ErrorBoundary>
      <EditorShell />
    </ErrorBoundary>
  );
}
