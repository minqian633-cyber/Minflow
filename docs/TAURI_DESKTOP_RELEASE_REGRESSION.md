# Tauri Desktop Release Regression

This document records the current desktop release regression status for the
Tauri / WebView2 build. It is a working release checklist, not an architecture
proposal.

## Current Target

- Web runtime: Next.js remains supported.
- Desktop runtime: Tauri / WebView2.
- Shared layer: React canvas UI, core workflow services, storage protocols.
- Current desktop artifact:
  - `D:\AI\Suju\Minflow\src-tauri\target\release\minflow.exe`
  - `D:\AI\Suju\Minflow\src-tauri\target\release\bundle\nsis\Minflow_0.1.0_x64-setup.exe`

## Out Of Scope For This Pass

- Exact 2K / 4K provider protocol and exact output dimensions.
- Provider-specific model suffix rules such as `gpt-image-2-2k` or `gpt-image-2-4k`.

These remain open until the upstream provider documentation is checked.

## Latest Regression Results

All checks below used the final release EXE with isolated temporary app data.
Live provider credentials were passed through process environment variables and
were not written to the repository.

| Area | Result | Notes |
| --- | --- | --- |
| API settings UI | Passed | Final EXE opened the real settings panel, verified the provider connection, fetched 833 models, saved settings, restarted, and restored settings. Warnings: 0. |
| Text-to-image UI | Passed | `gpt-image-2`, `1:1`, `1k`; generated image displayed, persisted as mediaRef, and restored after restart. Window non-responsive samples: 0. |
| Reference-image UI | Passed | Local reference mediaRef was seeded, final EXE generated from the reference image, canvas stayed pannable, generated media restored after restart. Window non-responsive samples: 0. |
| Pixel-locked redraw | Passed | Final EXE bridge operation generated and composited a `1024x1024` result, persisted mediaRef, and restored after restart. |
| Outpaint | Passed | Final EXE bridge operation generated and composited a `1024x768` result, persisted mediaRef, and restored after restart. |
| Manual redraw | Generated but size assertion failed | The provider returned `1254x1254` while the regression script expected `1024x1024`. Web and Tauri both preserve raw manual edit output, so this is tracked with the provider size-protocol work rather than as a desktop-only bridge failure. |

## Confirmed Fixed In Current Desktop Path

- Final EXE launches without requiring a local Next.js server.
- Canvas font stack matches the Web canvas stack.
- API settings can be read, saved, redacted in UI, and restored after restart.
- Provider model fetch works in the desktop settings UI.
- Real image generation does not freeze the WebView window.
- Canvas can pan during live provider generation.
- Cancelling generation sends a backend Tauri cancellation request.
- Generated images are stored through desktop asset media commands.
- Generated mediaRefs can display in the canvas and survive restart.
- Asset and history UI smoke passes for media display and desktop download.

## Remaining Release Risks

| Priority | Item | Current Status | Next Action |
| --- | --- | --- | --- |
| P0 | Clean Windows machine acceptance | Not yet verified outside this dev machine | Copy the latest release kit to another clean Windows PC and run the included preflight script. |
| P1 | Exact provider size protocol | Open | Check provider docs for 1K / 2K / 4K, model suffixes, and ratio parameters, then update runtime payload mapping and release assertions. |
| P1 | Manual redraw output sizing | Open, grouped with size protocol | Decide whether raw manual edit should preserve provider output or be normalized to requested edit size. Keep Web and Tauri behavior equivalent. |
| P1 | Codex Agent cold-start UX | Open | Investigate CLI / sidecar launch path, avoid visible terminal flashes, and add a non-blocking startup state. |
| P2 | Full user workflow matrix | Partially covered | Add/execute checks for import/export, batch history actions, large project restore, multi-reference images, and multi-turn Agent usage. |
| P2 | Legacy Electron / Next standalone build | Isolated, not blocking Tauri | Investigate only if the Electron standalone route remains a supported deliverable. |

## Recommended Next Step

Continue with P0 clean Windows acceptance first. If it passes, the desktop build
is close to a user-facing beta except for the known provider size-protocol work
and Codex Agent cold-start polish.
