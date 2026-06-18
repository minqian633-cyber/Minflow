import { useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";

// Hidden release-only validation hook. The Rust command is a no-op unless
// MINFLOW_TAURI_RELEASE_SMOKE=1 is present in the desktop process environment.
export function useReleaseSmokeProbe() {
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) {
      return;
    }
    startedRef.current = true;

    void invoke("run_desktop_release_smoke").catch(() => {
      // The command writes a redacted result file when enabled. Normal app runs
      // should never surface release-smoke internals to the user.
    });
  }, []);
}
