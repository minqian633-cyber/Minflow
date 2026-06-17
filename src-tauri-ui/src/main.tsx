import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";

// Tauri loads this static entry after Vite builds it into dist/tauri-spike.
createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
