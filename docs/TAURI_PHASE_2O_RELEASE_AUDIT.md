# Tauri Phase 2O Release Audit

Date: 2026-06-17

This document records the release-readiness audit after Phase 2O. It is intentionally documentation-only: no canvas behavior, provider/API logic, history semantics, UI, or storage runtime was changed in this phase.

## Scope

Phase 2O moved generated image results toward desktop-safe media references:

- `affcfd5` - project save/load protects `asset-media` `mediaRef` references.
- `f1c70c8` - remote generated results, outpaint, redraw, and Codex API image results can store media in Tauri AppData.
- `fc4962a` - local crop results can store media in Tauri AppData.
- `97cf704` - Codex sidecar generated-image history avoids duplicated data URLs when `mediaRef` is available.

The Web / Next / Electron routes remain in place. Tauri uses the Vite/WebView2 desktop route and does not require the Next server for the desktop shell.

## Verification Run

The following checks passed on the development machine:

```bash
npm.cmd run verify:tauri-desktop
npm.cmd run verify:tauri-project-storage
npm.cmd run verify:tauri-navigation
npm.cmd run verify:tauri-project-home
npm.cmd run verify:tauri-workflow-route
npm.cmd run verify:tauri-workflow-canvas
npm.cmd run verify:tauri-asset-storage
npm.cmd run verify:tauri-asset-history
npm.cmd run verify:tauri-project-media-ref
npm.cmd run verify:tauri-generated-assets
npm.cmd run verify:tauri-crop-assets
npm.cmd run verify:tauri-codex-history
npm.cmd run verify:canvas-history
node scripts\verify-canvas-project-persistence.mjs
node scripts\verify-canvas-image-source-stability.mjs
npx.cmd tsc --noEmit
npm.cmd run lint
npm.cmd run tauri:check
npm.cmd run build
npm.cmd run dist:win:tauri
npm.cmd run verify:tauri-release
```

Notes:

- `npm.cmd run dist:win:tauri` completed successfully.
- The NSIS build did not emit the previous Tauri file-lock warning.
- Vite still reports a large desktop canvas chunk. This is a performance warning, not a release blocker for this audit.
- `npm.cmd run build` confirms the existing Next/Web route still builds.

## Release Artifacts

The verified Windows artifacts are:

```text
D:\AI\Suju\Minflow\src-tauri\target\release\minflow.exe
D:\AI\Suju\Minflow\src-tauri\target\release\bundle\nsis\Minflow_0.1.0_x64-setup.exe
```

Observed sizes:

```text
minflow.exe                         9,423,360 bytes
Minflow_0.1.0_x64-setup.exe         2,376,066 bytes
```

The installer path and product/version were verified by:

```bash
npm.cmd run verify:tauri-release
```

## Data And Secret Safety

Do not distribute or commit:

- `.env.local`
- `.env*`
- `.minflow-data`
- `.next`
- `node_modules`
- `.codex-runlogs`
- `.playwright-cli`
- `logs`
- `public/minflow-*`
- generated images or private user materials
- real API keys, tokens, cookies, or private settings

The Tauri desktop storage root currently still uses the legacy directory name `MinflowTauriSpike`. The `tauri.conf.json` asset protocol scope and Rust storage root are consistent, so this is not a runtime blocker. Renaming it should be a separate data-migration phase because it can affect existing local desktop data.

## Release Readiness

Phase 2O is ready for a clean Windows smoke test using:

```text
D:\AI\Suju\Minflow\docs\TAURI_CLEAN_WINDOWS_SMOKE.md
```

Minimum manual smoke coverage:

- launch `minflow.exe`
- run the NSIS installer and launch installed `Minflow`
- open the project list
- create/open a canvas project
- save, close, and reopen the project
- verify API settings persist without exposing real keys
- drag or upload an image, then close and reopen
- run one low-cost image generation only after API settings are confirmed

## Remaining Risks

- Clean-machine WebView2 availability still needs manual confirmation on another Windows PC.
- Large desktop canvas chunk can affect first open time; optimize only after functional smoke passes.
- The legacy `MinflowTauriSpike` AppData directory name should be migrated later with an explicit backup and data migration plan.
- Full project export/import for cross-computer material migration remains separate work.

## Recommended Next Step

Next phase should be a clean Windows smoke test, not more architecture work. Use the generated EXE and NSIS installer on another Windows computer, record failures without copying secrets, then decide whether to optimize startup, rename the AppData root, or build project export/import next.
