# Tauri Phase 3 AI Runtime Gap Audit

Date: 2026-06-18

Status: P3A audit. This phase is documentation-only. It does not change canvas behavior, API payloads, provider settings, Agent logic, history semantics, or UI.

## Scope

This audit checks the remaining gaps after the Tauri desktop shell, storage bridge, generated-result media storage, API settings bridge, provider model fetch, provider verification, and model connection test have been migrated.

The goal is to avoid asking Min to test a desktop build that still has known server-runtime blockers. The desktop app should be treated as incomplete until the runtime gaps below are closed and verified.

## Current Baseline

- Tauri desktop uses the Vite/WebView2 static shell. It does not run the Next.js server.
- Web / Next / Electron paths remain in place and must keep working.
- API settings read/write, key redaction, saved-key placeholders, provider model fetch, provider verification, and model-level connection test now have Tauri commands.
- Project storage, asset/history storage, stable uploaded image storage, project mediaRef hydration, generated result media storage, crop result media storage, and Codex generated-image history media mapping already have desktop verification scripts.
- `graphify-out/` is not present, so this audit used source inspection and existing verification scripts instead of a full graph scan.

## Already Desktop-Safe Or Partially Bridged

| Area | Desktop path | Evidence |
| --- | --- | --- |
| Tauri shell/build metadata | Static Vite app bundled by Tauri | `src-tauri/tauri.conf.json`, `vite.tauri.config.ts`, `scripts/verify-tauri-desktop-build.mjs` |
| Canvas project list/read/write/delete | Tauri Rust project storage commands | `src/components/workflow/project-storage.ts`, `src/components/workflow/desktop-project-storage.ts`, `src-tauri/src/projects.rs` |
| Uploaded/stable canvas images | Tauri media storage before Web API fallback | `src/components/workflow/canvas-interactions/canvas-image-input-helpers.ts`, `src/components/workflow/desktop-asset-storage.ts`, `src-tauri/src/assets.rs` |
| Asset/history store | Desktop asset/history services | `src/components/workflow/asset-history-service.ts`, `src/components/workflow/desktop-asset-history-service.ts` |
| Saved project mediaRef hydration | Desktop mediaRef resolver | `src/components/workflow/canvas-persistence/workflow-document-hydration.ts`, `src-tauri/src/assets.rs` |
| Generated image result media | Desktop media storage when available | `src/components/workflow/image-result-asset.ts`, `scripts/verify-tauri-generated-result-assets.mjs` |
| Crop result media | Desktop media storage from crop executor | `src/components/workflow/crop/crop-command-executor.ts`, `scripts/verify-tauri-crop-result-assets.mjs` |
| API settings | Tauri read/write with public redaction and placeholder preservation | `src/components/workflow/api-settings/api-settings-client.ts`, `src-tauri/src/api_settings.rs` |
| Provider model fetch / verify / test | Tauri provider commands | `src-tauri/src/api_provider_models.rs`, `src-tauri/src/api_settings_test.rs` |

## Remaining Next API Runtime Gaps

These are still direct `/api/...` calls from the static desktop UI. They cannot work in the Tauri static shell until each one gets a desktop bridge or a different runtime strategy.

| Priority | Feature | Frontend caller | Next route | Server/runtime dependency | Desktop impact | Recommended phase |
| --- | --- | --- | --- | --- | --- | --- |
| P3B | Visual reverse / image reasoning | `src/components/workflow/canvas-operations/use-visual-reverse-runner.ts` | `/api/ai/reason` | `src/app/api/ai/reason/route.ts` uses Node runtime, prompt file reads, API settings runtime resolver, and `runReasoning` from `src/lib/comfly.ts` | Visual reverse cannot reliably call the reasoning model in static desktop | First AI runtime bridge candidate |
| P3C | Text-to-image generation | `src/components/workflow/generation/image-generation-command-executor.ts` | `/api/ai/image` | `src/app/api/ai/image/route.ts` uses Node runtime, `src/lib/comfly.ts`, image URL diagnostics, generated image persistence, and provider-specific request shaping | Main image generation remains server-dependent | After P3B proves the bridge pattern |
| P3D | Redraw / image edit | `src/components/workflow/redraw/redraw-command-executor.ts` | `/api/ai/image` | Same route plus image edit/composite inputs and masks | Redraw remains server-dependent | Separate from text-to-image because payload and image handling are higher risk |
| P3E | Outpaint | `src/components/workflow/expand/outpaint-command-executor.ts` | `/api/ai/outpaint` | `src/app/api/ai/outpaint/route.ts`, `src/lib/ai/image-outpaint.ts`, `src/lib/ai/image-outpaint-provider.ts`, `sharp`, asset media writes, provider edit calls | Outpaint remains server-dependent | After image edit bridge decisions |
| P3F | Detail page single-screen generation | `src/components/workflow/canvas-operations/use-detail-page-generation-runner.ts` | `/api/generate-screen` | `src/app/api/generate-screen/route.ts` reads `tishici`, uses `sharp`, writes `public/minflow-assets`, and calls image provider runtime | Detail page generation remains server-dependent | After the base image generation bridge |
| P3G | Long image stitch | `src/components/workflow/canvas-operations/use-detail-page-generation-runner.ts` | `/api/workflow/long-image-stitch` | `src/features/detail-page/services/longpage/LongPageStitcher.ts` uses Node fs/path and `sharp` | Long-page stitching remains server-dependent | Can be Rust-side image processing or a dedicated JS sidecar decision |
| P4A | Workflow Agent run | `src/components/workflow/agent/use-workflow-agent.ts` | `/api/workflow-agent/run` | `src/lib/workflow-agent/agent-orchestrator.ts` and schema/runtime orchestration | Workflow Agent cannot run from static desktop through this route | After AI runtime bridge, because Agent depends on AI tools |
| P4A | Workflow Agent chat persistence | `src/components/workflow/project-storage.ts` | `/api/canvas-projects/:id/agent-chat` | Project agent chat store is still a Next route path | Agent chat history read/write can fail in Tauri static desktop | Bundle with Workflow Agent desktop persistence |
| P4B | Codex sidecar runtime | `src/components/workflow/agent/use-codex-sidecar-agent.ts` | `/api/codex-sidecar/*` and `/api/canvas-projects/:id/codex-agent-chat` | `src/lib/codex-sidecar/codex-runtime.ts` uses Node child process, fs, readline, streams, and workspace paths | Codex Agent sidecar is not desktop-static ready | Separate runtime project, not part of base image generation |
| P4B | Codex generated image import | `src/components/workflow/canvas-operations/use-codex-generated-image-insert-actions.ts` | `/api/codex-sidecar/image` | Reads files from the Codex sidecar workspace through a Next route | Codex-generated image insert still depends on the server route | Bundle with Codex sidecar bridge |
| P5 | Asset/history download buttons | `src/components/workflow/WorkflowModals.tsx` | `/api/assets/:id/download`, `/api/history/:id/download` | Next routes copy media to downloads through server-side stores | Download actions can fail in static desktop | Lower risk, use Tauri dialog/shell strategy later |
| P5 | Node image download helper | `src/components/workflow/canvas-operations/use-node-image-actions.ts` | `/api/workflow/node-image-download` | Server-side image download helper | Node image download can fail in static desktop | Lower risk, after core generation works |

## Main Finding

The remaining blocker is not the Tauri package format itself. The blocker is the runtime boundary:

- Tauri static desktop has no Next server.
- The remaining AI and Agent features still call Next API routes.
- Those routes contain server-only code such as `node:http`, `node:https`, `node:fs`, `node:child_process`, `sharp`, environment variable access, and server-side API key resolution.
- Moving these calls directly into the browser would expose keys and break the project security rule.

So the correct direction is still Tauri, but every secret-bearing or Node-only capability needs a narrow desktop runtime bridge.

## Recommended Next Sequence

| Phase | Goal | Why this order |
| --- | --- | --- |
| P3B | Add a narrow desktop AI reasoning bridge for `/api/ai/reason` through a frontend facade and Rust command | Smaller than image generation, proves key-safe AI runtime without changing canvas UI |
| P3C | Add desktop text-to-image generation bridge for `/api/ai/image` without redraw/edit first | Main user value, but larger provider response handling |
| P3D | Add redraw/image-edit bridge | Same route name as generation, but mask/reference behavior is riskier and should be isolated |
| P3E | Add outpaint bridge | Requires image preparation, masks, provider edit, and result composition |
| P3F | Add detail-page generation and long-stitch desktop strategy | Depends on image generation and Node/sharp replacement choice |
| P4A | Add Workflow Agent run and chat persistence desktop bridge | Agent should consume stable AI/runtime tools, not be the first migration target |
| P4B | Add Codex sidecar desktop runtime bridge | It is a separate child-process/runtime problem |
| P5 | Add desktop download actions | Useful polish, not a core blocker for generation |

## P3B Guardrails

Recommended P3B white-list:

- Add a new frontend facade near the AI caller, for example `src/components/workflow/ai-runtime/ai-reason-client.ts`.
- Update only `src/components/workflow/canvas-operations/use-visual-reverse-runner.ts` to use the facade.
- Add a new Rust module such as `src-tauri/src/ai_reason.rs`.
- Register one new Tauri command in `src-tauri/src/main.rs`.
- Add verification script(s) for the facade and Rust command registration.

P3B must not:

- Touch `/api/ai/image`, redraw, outpaint, detail-page generation, Workflow Agent, or Codex sidecar.
- Move API keys into frontend code.
- Import Tauri APIs directly inside `WorkflowCanvas.tsx`.
- Change existing Web / Next route behavior.
- Change UI, history, selection, overlay, or canvas node semantics.

## Validation For P3B

Minimum expected checks after implementation:

```bash
npm.cmd run verify:tauri-api-settings
npm.cmd run verify:tauri-provider-models
npm.cmd run verify:tauri-provider-verify
npm.cmd run verify:tauri-api-settings-test
npm.cmd run tauri:check
npx.cmd tsc --noEmit
npm.cmd run lint
cargo fmt --check --manifest-path src-tauri/Cargo.toml
git diff --check
```

If P3B changes executable behavior, add and run a dedicated `verify:tauri-ai-reason` check before asking Min to manually test.

