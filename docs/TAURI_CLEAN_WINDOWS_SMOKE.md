# Tauri Clean Windows Smoke Checklist

Date: 2026-06-18

This checklist is for validating the Minflow Tauri desktop build on another Windows computer. It is intentionally focused on release smoke testing, not development.

## Current Build

Use these artifacts from the development machine:

```text
D:\AI\Suju\Minflow\src-tauri\target\release\minflow.exe
D:\AI\Suju\Minflow\src-tauri\target\release\bundle\nsis\Minflow_0.1.0_x64-setup.exe
```

Observed artifact sizes on 2026-06-18:

```text
minflow.exe                         13,529,600 bytes
Minflow_0.1.0_x64-setup.exe          3,729,248 bytes
```

Observed SHA256 hashes on 2026-06-18:

```text
minflow.exe
C90BF7E91C6C0500EC48F693507047274B3DFBA0912776B115CED8D89AAC0379

Minflow_0.1.0_x64-setup.exe
12F5485EC25D50457D9606540FB391475E0054CBFF8B448CC1533AD204A001E6
```

Do not copy these files:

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

The following checks passed on the development machine before asking for clean-machine testing:

```bash
npm.cmd run dist:win:tauri
npm.cmd run verify:tauri-release
npm.cmd run verify:tauri-release-launch
npm.cmd run verify:tauri-desktop
npm.cmd run verify:tauri-project-storage
npm.cmd run verify:tauri-project-home
npm.cmd run verify:tauri-workflow-route
npm.cmd run verify:tauri-workflow-canvas
npm.cmd run verify:tauri-asset-storage
npm.cmd run verify:tauri-asset-history
npm.cmd run verify:tauri-project-media-ref
npm.cmd run verify:tauri-generated-assets
npm.cmd run verify:tauri-crop-assets
npm.cmd run verify:tauri-codex-history
npm.cmd run verify:tauri-api-settings
npm.cmd run verify:tauri-api-settings-test
npm.cmd run verify:tauri-provider-models
npm.cmd run verify:tauri-provider-verify
npm.cmd run verify:tauri-ai-reason
npm.cmd run verify:tauri-ai-image
cargo test --manifest-path src-tauri/Cargo.toml -- --test-threads=1
```

Process-level smoke tests also passed:

- `npm.cmd run verify:tauri-release-launch` opened `minflow.exe` with isolated `APPDATA`.
- The launch produced a responsive `Minflow` window.
- The isolated launch created desktop data directories for `projects` and `settings`.
- The launch smoke reports `windowReadyMs` and `dataReadyMs` for startup comparison.

Known automation limitation:

- The Windows UI screenshot/click helper failed in this Codex environment because its `@oai/sky` internal export path was unavailable. UI click-through must still be tested manually on the target computer.

## Clean Machine Test Matrix

Run both launch modes on the target computer if possible:

| Mode | Artifact | Goal |
| --- | --- | --- |
| Portable EXE | `minflow.exe` | Confirms the raw Tauri app can open without installation. |
| NSIS installer | `Minflow_0.1.0_x64-setup.exe` | Confirms the normal Windows install path works. |

## Basic Launch Test

1. Copy only the two release artifacts to the target computer.
2. Run `minflow.exe`.
3. Confirm the window title is `Minflow`.
4. Confirm the first screen is not blank.
5. Confirm no WebView2 missing-runtime error appears.
6. Close the window.
7. Open `minflow.exe` again.
8. Confirm it still opens normally.

Pass criteria:

- Startup does not crash.
- The window is responsive.
- The app does not require a local Next.js server.
- The app does not ask for development files.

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
5. Add one simple text node.
6. Wait for save behavior, or use the existing save flow if visible.
7. Close Minflow.
8. Reopen Minflow and open the same project.
9. Confirm the text node is still present.

Pass criteria:

- Project list loads.
- Project can be created or opened.
- Canvas can be opened.
- Project content survives app restart.

## API Settings Test

Do not paste real API keys into screenshots, chat, or logs.

1. Open API settings.
2. Add or edit one provider configuration.
3. Save the settings.
4. Close Minflow.
5. Reopen Minflow.
6. Open API settings again.
7. Confirm provider name, base URL, model IDs, and saved-key status persist.
8. If using a disposable key, run model fetch or connection test.

Pass criteria:

- Settings persist after restart.
- Saved keys are not displayed in full.
- Model fetch and connection test do not require the Next.js server.

## Image Generation Test

Run this only after API settings pass.

1. Use a low-cost image model.
2. Generate one small image from text.
3. Confirm the generated image appears on the canvas.
4. Close and reopen the project.
5. Confirm the generated image is still visible.

Pass criteria:

- Text-to-image request succeeds.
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

## Manual Redraw Test

1. Open redraw on an image node.
2. Switch to manual mode if the UI exposes a mode switch.
3. Paint a small mask area.
4. Run the redraw.
5. Confirm the result appears on canvas.
6. Close and reopen the project.
7. Confirm the redraw result is still visible.

Pass criteria:

- Mask payload is accepted.
- GPT image edit endpoint path works through Tauri.
- Result is stored and restored.

## Auto Pixel-Locked Redraw Test

1. Open redraw on an image node.
2. Use the default automatic / pixel-lock mode.
3. Paint a small mask area.
4. Run the redraw.
5. Confirm only the masked area changes as much as possible.
6. Close and reopen the project.
7. Confirm the composite result is still visible.

Pass criteria:

- Auto redraw does not show a "not migrated" error.
- Unmasked pixels are preserved as much as possible.
- Result metadata should behave as a composite image, not only a raw provider edit.

## Failure Classification

Use this table to decide what failed:

| Symptom | Likely area |
| --- | --- |
| App does not launch | Tauri/WebView2/runtime packaging |
| Project list missing or project cannot save | Desktop project storage |
| API settings disappear after restart | Desktop API settings storage |
| Model fetch fails but settings persist | Provider model bridge |
| Text-to-image fails | AI image runtime bridge |
| Reference image fails | Reference image edit bridge |
| Manual redraw fails | Mask edit bridge |
| Auto redraw says not migrated or changes outside mask | Pixel-locked composite bridge |
| Image works until restart, then disappears | Desktop mediaRef / asset storage |

## Result Template

Fill this out on the target computer. Do not include real keys or private images.

```text
Tester:
Date:
Windows version:
WebView2 already installed: yes / no / unknown
Artifact tested: minflow.exe / NSIS installer / both

Basic launch:
Installer:
Project list:
Canvas open:
Project save and reopen:
API settings persist:
Model fetch / connection test:
Text-to-image:
Reference image:
Manual redraw:
Auto pixel-locked redraw:
Media visible after restart:

Startup time estimate:
Errors shown:
Screenshots captured: yes / no
Notes:
```

## Next Decision

After this clean-machine smoke test:

- If launch is slow but functional, do startup profiling next.
- If API and generation work but media migration is awkward, build project export/import next.
- If clean-machine launch fails, fix packaging/WebView2/runtime first.
- If generation fails, fix the specific Tauri AI bridge before adding more desktop features.
