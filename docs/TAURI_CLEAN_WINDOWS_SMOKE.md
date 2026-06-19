# Tauri / WebView2 Clean Windows Acceptance Checklist

Date: 2026-06-19

This document is the release acceptance checklist for the Minflow Tauri desktop build. It is not a feature plan. It records the current verified build, the automated checks that already passed on the development machine, and the exact manual smoke test that must be run on another clean Windows computer before calling the desktop EXE release-ready.

## Release Goal

Final desktop target:

```text
Web: Next.js
Desktop: Tauri / WebView2
Shared: React UI + core canvas business services + data protocol
```

The desktop build must keep the existing Web build usable and must match the Web canvas experience for:

- project list, project open, project save, project restore
- canvas pan / zoom / nodes / history
- API settings persistence and saved-key redaction
- provider model fetch and connection test
- reasoning / chat model calls
- image generation and image display on canvas
- generated media restore after app restart
- Agent and Codex-side runtime paths where the local machine supports them
- fonts and first-screen UI matching the Web canvas

## Current Verified Artifacts

Use these artifacts from the development machine:

```text
D:\AI\Suju\Minflow\src-tauri\target\release\minflow.exe
D:\AI\Suju\Minflow\src-tauri\target\release\bundle\nsis\Minflow_0.1.0_x64-setup.exe
```

After a successful `npm.cmd run tauri:build`, generate a clean copy kit with:

```bash
npm.cmd run package:tauri-clean-windows
```

The generated kit is written under `D:\AI\Suju\Minflow\release\minflow-tauri-clean-windows-*` and includes the EXE, installer, SHA256 file, hash verification helper, and this checklist.

The kit also includes a dependency-free clean-profile portable preflight. On the target computer, double-click:

```text
RUN_CLEAN_WINDOWS_PREFLIGHT.cmd
```

It verifies all hashes, launches only the copied `minflow.exe` with isolated temporary `APPDATA` / `LOCALAPPDATA`, confirms the embedded Tauri/WebView2 page and responsive window, checks desktop project-store bootstrap, and writes `MINFLOW_CLEAN_WINDOWS_PREFLIGHT_RESULT.json`. It does not read API settings or include keys in the result.

Before copying the kit to another computer, verify the generated kit on the development machine:

```bash
npm.cmd run verify:tauri-clean-windows-kit -- --kit release\minflow-tauri-clean-windows-<timestamp>
```

For a full development-machine release gate, run:

```bash
npm.cmd run verify:tauri-release-gate
```

To include the paid/network provider smoke, pass temporary live environment variables and add `--live`:

```bash
npm.cmd run verify:tauri-release-gate -- --live
```

To include the final EXE UI live smoke, which clicks the real desktop UI, triggers a live image generation, checks window responsiveness, checks canvas panning during generation, and reopens the app to verify media restore, add `--ui-live`:

```bash
npm.cmd run verify:tauri-release-gate -- --live --ui-live
```

To include the final EXE reference-image UI live smoke, which seeds a local desktop `asset-media` reference image, opens the real canvas UI, generates an image from that reference, checks window responsiveness and canvas panning during generation, and restarts the app to verify media restore, add `--reference-ui-live`:

```bash
npm.cmd run verify:tauri-release-gate -- --reference-ui-live
```

To include the final EXE API settings UI live smoke, which opens the real desktop API settings panel, checks saved-key redaction, fetches provider models, applies `MINFLOW_LIVE_IMAGE_MODEL` / `MINFLOW_LIVE_REASON_MODEL`, saves settings, and restarts the app to verify restore, add `--api-settings-ui-live`:

```bash
npm.cmd run verify:tauri-release-gate -- --api-settings-ui-live
```

Observed artifacts on 2026-06-19:

```text
minflow.exe                         15,195,136 bytes
Minflow_0.1.0_x64-setup.exe          4,115,764 bytes
```

Observed SHA256 hashes on 2026-06-19:

```text
minflow.exe
FDD3D86579986F4D5490059C7A762BCCFF086CA5870D90C039B257989D4CD4BE

Minflow_0.1.0_x64-setup.exe
CD1AC46CC12D503B745B2B4AB1C82CF3FB7C6C7D605F6615DDADD565C35CE625
```

Latest generated clean Windows acceptance kit after the 2026-06-19 non-live release gate:

```text
D:\AI\Suju\Minflow\release\minflow-tauri-release-gate-nonlive-current.zip
SHA256: 4B246FD3621E7A224592BBE4E43354EDA23A64CA443641DD1B97F8E98AF50059
```

Do not copy these files to the target computer:

```text
.env.local
.env*
.minflow-data
.next
node_modules
.codex-runlogs
.playwright-cli
logs
public/minflow-*
generated images
private user materials
real API keys, tokens, cookies, or private settings
```

## Development Machine Baseline

The following checks passed on the development machine before clean-machine testing.

Build and release checks:

```bash
npm.cmd run build
npm.cmd run tauri:build
npm.cmd run verify:tauri-release
npm.cmd run verify:tauri-release-launch
npm.cmd run verify:tauri-release-cdp-launch
npm.cmd run verify:tauri-release-live-smoke
npm.cmd run verify:tauri-release-ui-live-smoke
npm.cmd run verify:tauri-release-reference-ui-live-smoke
npm.cmd run verify:tauri-release-api-settings-ui-live-smoke
npm.cmd run verify:tauri-codex-app-server-live
```

Desktop bridge checks:

```bash
npm.cmd run verify:tauri-project-storage
npm.cmd run verify:tauri-api-settings
npm.cmd run verify:tauri-provider-models
npm.cmd run verify:tauri-provider-verify
npm.cmd run verify:tauri-ai-reason
npm.cmd run verify:tauri-ai-image
```

Asset and media checks:

```bash
npm.cmd run verify:tauri-asset-storage
npm.cmd run verify:tauri-asset-history
npm.cmd run verify:tauri-project-media-ref
npm.cmd run verify:tauri-generated-assets
npm.cmd run verify:tauri-crop-assets
npm.cmd run verify:tauri-outpaint
npm.cmd run verify:tauri-downloads
```

Canvas and UI checks:

```bash
npm.cmd run verify:tauri-workflow-route
npm.cmd run verify:tauri-project-home
npm.cmd run verify:tauri-workflow-canvas
npm.cmd run verify:tauri-workflow-ui-smoke
npm.cmd run verify:tauri-navigation
npm.cmd run verify:canvas-history
npm.cmd run verify:clipboard-images
npm.cmd run verify:node-snapping
```

Agent and Codex runtime checks:

```bash
npm.cmd run verify:tauri-agent-chat-storage
npm.cmd run verify:tauri-workflow-agent-run
npm.cmd run verify:tauri-image-question-media
npm.cmd run verify:tauri-codex-agent-chat-storage
npm.cmd run verify:tauri-codex-sidecar-settings
npm.cmd run verify:tauri-codex-runtime-detect
npm.cmd run verify:tauri-codex-runtime-session
npm.cmd run verify:tauri-codex-history
```

Runtime unit checks:

```bash
npm.cmd run verify:tauri-api-settings-runtime
npm.cmd run verify:tauri-api-settings-test-runtime
npm.cmd run verify:tauri-provider-models-runtime
npm.cmd run verify:tauri-ai-reason-runtime
npm.cmd run verify:tauri-ai-image-runtime
cargo test --manifest-path src-tauri\Cargo.toml codex_runtime::tests -- --test-threads=1
```

General checks:

```bash
npx.cmd tsc --noEmit
npm.cmd run lint
cargo check --manifest-path src-tauri\Cargo.toml
git diff --check
```

Latest automated observations:

- `npm.cmd run verify:tauri-release-gate -- --out release\minflow-tauri-release-gate-nonlive-current` passed after rebuilding the final EXE and installer. It verified release artifacts, basic EXE/WebView2 launch, workflow UI smoke, packaged a clean Windows kit, verified hashes, and launch-smoked the copied kit.
- `verify:tauri-release-cdp-launch` now passes in the current Codex session and can attach Playwright to the final EXE WebView2 before UI smoke.
- The complete live release gate reached the temporary provider, fetched the model list, completed real image generation, and restored the persisted desktop media reference.
- `verify:tauri-release-launch` opened the final `minflow.exe` with isolated app data.
- `verify:tauri-release-cdp-launch` is the no-API preflight for final-EXE UI automation: it opens `minflow.exe`, waits for WebView2 DevTools, and verifies Playwright can attach to the embedded WebView before any paid/network live smoke is attempted.
- `verify:tauri-release-launch` currently passes as a basic EXE/WebView2 preflight without requiring a local Next.js server; in the current Codex session, window-title probing may remain unavailable and is treated as diagnostic only.
- The launch smoke reports startup timing for comparison. The latest basic gate observed WebView2 DevTools readiness in about `0.9s`; the copied-kit clean-profile preflight completed in about `3.2s` including hash verification and project-store bootstrap.
- `verify:tauri-workflow-ui-smoke` confirmed the canvas remains pannable while image generation is running.
- The UI smoke saw the expected font stack: `Inter, "PingFang SC", "Microsoft YaHei", system-ui, sans-serif`.
- `verify:tauri-release-live-smoke` passed with a disposable live provider key, fetched 5 models, generated a `gpt-image-2-2k` image, stored it, restored the project media reference, and continuously sampled the final EXE window responsiveness during live generation.
- `verify:tauri-release-ui-live-smoke` is the stricter final-EXE UI check: it starts `minflow.exe`, connects to the embedded WebView2 through a temporary DevTools port, opens a seeded project from the real project home, clicks the real canvas generate button, samples Windows responsiveness while the provider request is running, verifies the canvas can pan during generation, verifies the generated image is visible, and restarts the EXE to verify media restore.
- `verify:tauri-codex-app-server-live` passed on the development machine with local Codex CLI available.
- The full release gate `npm.cmd run verify:tauri-release-gate -- --out release\minflow-tauri-release-gate-live-smoke --build --live --codex-live` passed after rebuilding the final EXE and installer.
- The latest live release gate generated a `gpt-image-2-2k` image, decoded it as `1254x1254`, stored `766,919` bytes, restored the project media reference, and verified Codex app-server startup.
- The responsive live release gate `npm.cmd run verify:tauri-release-gate -- --out release\minflow-tauri-release-gate-responsive-live --live` passed with the rebuilt final EXE. It sampled the release window 47 times during real provider generation and observed `0` non-responsive samples.
- The latest responsive live release gate generated a `gpt-image-2-2k` image, decoded it as `1254x1254`, stored `760,626` bytes, restored the project media reference, and produced `release\minflow-tauri-release-gate-responsive-live.zip`.
- The final-EXE UI live smoke exposed the desktop image display bug: `convertFileSrc` can produce an `asset.localhost` URL that WebView2 rejects with `403`, leaving the image node as a visible broken image even though the PNG file and project `mediaRef` were saved correctly.
- The desktop media display path now keeps `convertFileSrc` as the first choice and falls back to `read_desktop_media_ref` plus a tracked blob URL when the converted asset URL does not actually load. This keeps project JSON mediaRef-based and avoids persisting data URLs.
- A post-fix final-EXE UI live run completed the real UI flow through image generation, persisted media, EXE restart, and restored image visibility. It observed `60` animation frames during generation, `29` Windows responsiveness samples, `0` non-responsive samples, and `maxConsecutiveNonResponsiveMs=0`. That run failed only during temporary run-directory cleanup because Windows still held a file handle; cleanup is now retry-based and redacts retained settings on cleanup failure.
- Provider `openai_error` responses can still occur transiently. The complete release gate needed one text-to-image UI retry and then passed; provider failures remain distinguishable from canvas responsiveness or media-display failures.
- `verify:tauri-release-api-settings-ui-live-smoke` now covers the final EXE API settings UI path: it opens the real settings panel, verifies the saved provider key is not exposed in the DOM, runs the provider connection test, fetches models from the temporary live provider, applies `gpt-image-2-2k` and `gpt-5.5`, saves settings, restarts the EXE, and verifies the provider settings restore. The 2026-06-19 run found 5 provider models and completed with `0` warnings.
- The current final-EXE UI live image smoke passed with the temporary `apihost.cn` provider: it generated `gpt-image-2-2k`, observed `69` animation frames during generation, `44` Windows responsiveness samples, `0` non-responsive samples, `maxConsecutiveNonResponsiveMs=0`, confirmed canvas panning during generation, persisted `assets/originals/53d1397996de716e-763907.png`, restarted the EXE, and verified the generated image stayed visible.
- The latest complete release gate also passed the reference-image UI smoke, API settings UI smoke, and asset/history UI display plus download smoke. The text-to-image UI smoke needed one retry after a provider-side `openai_error`; its second attempt passed without a non-responsive window sample.
- `verify:tauri-release-reference-ui-live-smoke` extends the final-EXE UI smoke into image-to-image coverage: it writes a synthetic PNG into the isolated desktop asset store, seeds a source image node backed by `asset-media`, connects it to a target image generation node, clicks the real canvas generate button, and requires the target node, not just the reference node, to display a generated image after restart.
- No current development-machine CDP blocker remains. The outstanding release decision is the clean second-Windows acceptance described below.

## Live Smoke Environment

Only run live smoke tests with a temporary or disposable provider key. Do not commit, screenshot, paste, or log the real key.

```powershell
$env:MINFLOW_LIVE_API_BASE = "https://example-provider.test"
$env:MINFLOW_LIVE_API_KEY = "<temporary-disposable-key>"
$env:MINFLOW_LIVE_IMAGE_MODEL = "gpt-image-2-2k"
$env:MINFLOW_LIVE_REASON_MODEL = "gpt-5.5"

npm.cmd run verify:tauri-release-live-smoke
npm.cmd run verify:tauri-release-cdp-launch
npm.cmd run verify:tauri-release-ui-live-smoke
npm.cmd run verify:tauri-release-reference-ui-live-smoke
npm.cmd run verify:tauri-release-api-settings-ui-live-smoke

Remove-Item Env:\MINFLOW_LIVE_API_BASE
Remove-Item Env:\MINFLOW_LIVE_API_KEY
Remove-Item Env:\MINFLOW_LIVE_IMAGE_MODEL
Remove-Item Env:\MINFLOW_LIVE_REASON_MODEL
```

The release live smoke uses isolated app data and should not depend on the local project data directory.

## Clean Machine Test Matrix

Run both launch modes on the target computer if possible:

| Mode | Artifact | Goal |
| --- | --- | --- |
| Portable EXE | `minflow.exe` | Confirms the raw Tauri app can open without installation. |
| NSIS installer | `Minflow_0.1.0_x64-setup.exe` | Confirms the normal Windows install path works. |

## Basic Launch Test

### Automated Portable Preflight

1. Extract the complete acceptance ZIP to a normal writable folder.
2. Double-click `RUN_CLEAN_WINDOWS_PREFLIGHT.cmd`.
3. Wait for the Minflow window to open and close automatically.
4. Open `MINFLOW_CLEAN_WINDOWS_PREFLIGHT_RESULT.json` and confirm `status` is `passed`.
5. Keep that JSON with the test record; it contains startup/runtime diagnostics but no API key.

This automated check proves the copied portable EXE can start from an isolated empty profile without Node.js, npm, a Next.js server, or the source repository. It does not replace the feature tests below or the NSIS installer test.

1. Copy only the two release artifacts to the target computer.
2. Run `minflow.exe`.
3. Confirm the window title is `Minflow`.
4. Confirm the first screen is the project home, not a diagnostic page, blank page, or development shell.
5. Confirm no WebView2 missing-runtime error appears.
6. Close the window.
7. Open `minflow.exe` again.
8. Confirm it still opens normally.

Pass criteria:

- Startup does not crash.
- The window is responsive.
- The app does not require a local Next.js server.
- The app does not require source project files.
- The first screen matches the expected Minflow desktop project home.

## Installer Test

1. Run `Minflow_0.1.0_x64-setup.exe`.
2. Complete installation.
3. Launch `Minflow` from the installed app shortcut or Start menu entry.
4. Confirm the window title is `Minflow`.
5. Confirm the first screen is not blank.
6. Close and relaunch the installed app.

Pass criteria:

- Installer completes without NSIS errors.
- Installed app opens and relaunches.
- No source project directory is required on the target computer.

## Project And Canvas Test

1. Open the project list.
2. Create a test project.
3. Open the project canvas.
4. Confirm the canvas appears.
5. Pan and zoom the canvas.
6. Add one simple text node.
7. Confirm undo / redo still behaves normally for the added node.
8. Wait for save behavior, or use the existing save flow if visible.
9. Close Minflow.
10. Reopen Minflow and open the same project.
11. Confirm the text node is still present.

Pass criteria:

- Project list loads.
- Project can be created or opened.
- Canvas can be opened.
- Pan / zoom works.
- Basic history works.
- Project content survives app restart.

## API Settings Test

Do not paste real API keys into screenshots, chat, or logs.

1. Open API settings.
2. Add or edit one disposable provider configuration.
3. Save the settings.
4. Fetch provider models.
5. Run a connection test.
6. Close Minflow.
7. Reopen Minflow.
8. Open API settings again.
9. Confirm provider name, base URL, model IDs, and saved-key status persist.

Pass criteria:

- Settings persist after restart.
- Saved keys are not displayed in full.
- Model fetch works without the Next.js server.
- Connection test works without the Next.js server.

## Image Generation Test

Run this only after API settings pass.

1. Select `gpt-image-2-2k` or another disposable test image model.
2. Generate one image from text.
3. While generation is running, pan the canvas to confirm the UI is not locked.
4. Confirm the generated image appears on the canvas.
5. Close and reopen the project.
6. Confirm the generated image is still visible.

Pass criteria:

- Text-to-image request succeeds.
- The canvas remains interactive while generation is running.
- Generated result lands on canvas.
- Generated media is still visible after restart.

## Reference Image Test

1. Add or upload one small local image to the canvas.
2. Run a reference-image generation using that image.
3. Confirm the request completes.
4. Confirm the generated result appears on the canvas.
5. Close and reopen the project.
6. Confirm source and generated images are still visible.

Pass criteria:

- Reference image can be consumed by the desktop runtime.
- Media is stored through desktop asset storage.
- Reopen does not lose image references.

## Crop / Outpaint / Redraw Test

1. Run crop on one image node and confirm the result appears.
2. Run outpaint on one image node and confirm the result appears.
3. Run redraw or image edit if the current UI exposes it.
4. Close and reopen the project.
5. Confirm source and result images are still visible.

Pass criteria:

- Image operation results are stored through desktop asset storage.
- Reopen does not lose image references.
- No operation shows a desktop "not migrated" error.

## Agent And Codex Test

1. Open the Agent chat entry used by the workflow canvas.
2. Send one simple normal chat message.
3. Confirm the answer appears and is saved in desktop chat storage.
4. Run a simple workflow-agent action if available.
5. If Codex CLI is installed on the target computer, open Codex-related settings and confirm runtime detection.
6. If Codex CLI is not installed, confirm only Codex-specific features degrade and the normal canvas still works.

Pass criteria:

- Normal Agent chat does not block the canvas.
- Agent history persists where expected.
- Codex runtime detection works on machines that have Codex CLI installed.
- Missing Codex CLI does not break the rest of Minflow.

## Failure Classification

Use this table to decide what failed:

| Symptom | Likely area |
| --- | --- |
| App does not launch | Tauri/WebView2/runtime packaging |
| First screen is a diagnostic page | Desktop route bootstrap |
| Project list missing or project cannot save | Desktop project storage |
| API settings disappear after restart | Desktop API settings storage |
| Saved key is displayed in full | Key redaction / credential bridge |
| Model fetch fails but settings persist | Provider model bridge |
| Connection test fails for GPT-5 class models | Chat completion token parameter compatibility |
| Text-to-image fails | AI image runtime bridge |
| Canvas freezes during generation | UI async flow / generation overlay handling |
| Image appears before restart but disappears after restart | Desktop mediaRef / asset storage |
| Reference image fails | Reference image edit bridge |
| Crop / outpaint / redraw result disappears | Image operation asset persistence |
| Codex fails but normal canvas works | Codex runtime availability on that machine |
| Codex failure breaks unrelated canvas features | Desktop runtime isolation bug |

## Result Template

Fill this out on the target computer. Do not include real keys or private images.

```text
Tester:
Date:
Windows version:
WebView2 already installed: yes / no / unknown
Artifact SHA256 matches this document: yes / no
Artifact tested: minflow.exe / NSIS installer / both
Automated portable preflight: passed / failed
Automated preflight startupMs:
Automated preflight result attached: yes / no

Basic launch:
Installer:
Project list:
Canvas open:
Canvas pan / zoom:
Undo / redo:
Project save and reopen:
API settings persist:
Model fetch:
Connection test:
Text-to-image:
Canvas interactive during generation:
Generated image visible after restart:
Reference image:
Crop / outpaint / redraw:
Agent chat:
Codex runtime, if installed:

Startup time estimate:
Errors shown:
Screenshots captured: yes / no
Notes:
```

## Release Decision

This build is not accepted just because it opens. It is accepted only if the clean Windows test confirms:

- portable EXE and installer can launch
- project creation, canvas open, save, and reopen work
- API settings persist and keys stay redacted
- model fetch and connection test work with a disposable provider key
- image generation appears on canvas and survives restart
- canvas remains interactive during generation
- Agent basics work, and Codex-specific failures stay isolated when Codex CLI is unavailable

If any of these fail on the clean computer, fix that specific bridge or packaging issue before adding new desktop features.

## Current Progress

Current status after the 2026-06-19 automated pass:

```text
Development-machine automated validation: passed
Final EXE generated: passed
NSIS installer generated: passed
Live provider smoke on development machine: passed
Full release gate with build/live/Codex live checks: passed
Packaged isolated-profile portable preflight on development machine: passed
Clean Windows target-machine acceptance: pending
```

The next release gate is target-machine validation using this checklist.
