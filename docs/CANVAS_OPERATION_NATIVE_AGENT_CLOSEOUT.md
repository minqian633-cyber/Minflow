# Canvas Operation + Native Agent Phase Closeout

## Current Phase Conclusion

Canvas Operation phase 1 is complete. The first pass extracted the narrow operation builders for Crop, Outpaint, Redraw, Image Generation result handling, and shared remote image result asset preparation without moving React side effects out of `WorkflowCanvas.tsx`.

Native Canvas Agent blocking fixes are complete for this phase. The normal chat request validation issue, image reference usability issue, reference composition routing issue, and Agent image model option gap have been addressed on the native `/api/workflow-agent/run` path.

The Redraw failure-state UX fix is complete. Redraw failures now preserve or restore the source image edit context so users can keep editing mask and prompt after a failed request.

Current recommendation:

- Do not continue splitting history or notice helpers in this phase.
- Do not start a Canvas Command Executor in this phase.
- Do not perform large directory moves or create `src/features`.
- Do not start image layering in this phase.

## Completed Commits

- `91aa0fa docs: add canvas architecture guardrails`
  Established architecture guardrails for canvas work and side-effect boundaries.
- `a51895d refactor: extract crop operation builder`
  Extracted the pure Crop operation builder while keeping canvas side effects in `WorkflowCanvas.tsx`.
- `11efb78 refactor: extract outpaint operation builder`
  Extracted the pure Outpaint operation builder while preserving multi-result node behavior.
- `5465c9a refactor: extract redraw operation builder`
  Extracted the pure Redraw operation builder while preserving running, success, and failure semantics.
- `9d5449f refactor: extract image generation result builder`
  Extracted Image Generation result construction while preserving target image node refill behavior.
- `1033f7c fix: route reference composition before image questions`
  Fixed reference composition routing so multi-image generation intent is not mistaken for image question intent.
- `878c01e fix: add agent image model options`
  Added native Agent image model options including `gpt-image-2`, `nano banana pro`, and `nano banana 2`.
- `8e845aa refactor: extract image result asset preparation`
  Extracted shared remote image result asset preparation with fallback to the API image URL.
- `905ff51 fix: sanitize agent canvas image settings`
  Sanitized canvas node image generation settings before native Agent requests, avoiding schema failures from local ratios such as `559:342`.
- `e128de2 fix: stabilize agent image references before request`
  Added stable-source preflight for relevant native Agent image references before request construction.
- `a468843 fix: preserve redraw overlay on failure`
  Preserved or restored the source Redraw overlay after Redraw request failure.
- `8a1b13b fix: derive stale codex shim status`
  Fixed the existing Codex Agent hook lint issue by deriving `effectiveError` and `effectiveStatus` instead of synchronously setting state inside an effect.

## Current Extracted File Boundaries

The current extracted operation and asset files are:

- `src/components/workflow/crop/crop-operation.ts`
  Builds Crop result node, edge, artifacts, and history payload data for local crop export.
- `src/components/workflow/expand/outpaint-operation.ts`
  Builds Outpaint running and success/failure canvas result data, including multi-result image nodes.
- `src/components/workflow/redraw/redraw-operation.ts`
  Builds Redraw running, success, and failure result data for a single result node with outputs/artifacts.
- `src/components/workflow/generation/image-generation-operation.ts`
  Builds Image Generation result data for refilling the target image node rather than creating a new result node.
- `src/components/workflow/image-result-asset.ts`
  Prepares remote image result assets by reading dimensions, storing workflow image URLs, creating object URLs, tracking object URLs, and falling back to the original API image URL when storage fails.

These files should stay focused on pure operation/result preparation. They should not:

- Call React state setters.
- Call provider or API routes.
- Call `historyService`.
- Call `showNotice`.
- Own or call `applyCanvasStateChange`.
- Handle Agent behavior.

## WorkflowCanvas.tsx Remaining Responsibilities

`WorkflowCanvas.tsx` still owns the side-effect boundary for canvas operations. It currently remains responsible for:

- API requests.
- React state writes.
- `historyService` calls.
- `applyCanvasStateChange`.
- `showNotice`.
- `catch` and rethrow behavior.
- Selection state.
- Overlay state.
- Running state.
- Undo and redo integration.
- Tool entrypoint dispatch.

These responsibilities should not be split further right now. Future extraction should wait for a clear, small boundary and a real validation need.

## Native Canvas Agent Fixes

Native Canvas Agent means the `/api/workflow-agent/run` request path. It is separate from Codex Agent and `src/components/workflow/agent/use-codex-sidecar-agent.ts`.

Fixed in this phase:

1. Normal chat was blocked by schema validation when a Crop node carried a local pixel ratio such as `559:342`. This was fixed by `905ff51`.
2. Visible Crop/result image nodes could be judged unreadable by native Agent because their stable source was missing from the request context. This was fixed by `e128de2`.
3. Reference composition could be mistaken for `image_question`. This was fixed by `1033f7c`.
4. Agent image settings were missing model options. This was fixed by `878c01e`.

Codex Agent is a separate chain. This phase did not modify Codex Agent code.

## Redraw UX Fix

Before `a468843`, Redraw submit created a running result node and moved selection to that running/result node. Because the Redraw overlay depends on the active source image selection, this could unmount the overlay. On failure, users could lose the edit context needed to adjust the mask or prompt and retry.

`a468843` fixes the failure state by preserving or restoring the source image selection and active Redraw overlay after request failure. The source image remains selected, the overlay remains visible, and the prompt/mask remain available for editing.

The success path is unchanged:

- Successful Redraw closes the overlay.
- The result node is selected.
- The success result is written back to the same result node.

## Explicit Non-Goals

This phase should not continue into:

- Further history or notice extraction.
- Canvas Command Executor work.
- Large `src/features` directory moves.
- Image layering.
- Further Codex Agent behavior changes beyond the completed lint-only hook cleanup.
- Treating provider or relay API instability as a code regression.
- Unifying Crop, Outpaint, Redraw, and Image Generation semantics just for consistency.

The canvas tools intentionally keep different semantics:

- Crop creates a new local image result node.
- Outpaint creates one or more new image result nodes.
- Redraw creates a running result node and rewrites that same node on success or failure.
- Image Generation refills the target image node.

## Remaining Independent Issues

- The previous Codex Agent hook lint issue was fixed after the closeout in `8a1b13b fix: derive stale codex shim status`.
  The fix touched only `src/components/workflow/agent/use-codex-sidecar-agent.ts` and replaced the stale Codex shim ENOENT correction effect with `effectiveError` / `effectiveStatus` derivation.
  `npm.cmd run lint` is now fully green. This lint-only cleanup did not affect Canvas Operation, Native Canvas Agent, provider/API behavior, or lint configuration.
- Relay API or provider success-rate instability remains an environment concern and was not treated as a phase code regression.
- Future product features should be opened as separate tasks and should not be mixed into this phase.

## Recommended Next Route

1. Pause architecture splitting for now.
2. Return to real product features and real usage validation.
3. If future architecture work is needed, start with read-only audit, then extract one small shared helper at a time.
4. If Canvas Command Executor work resumes later, use Crop as the first pilot because it is local, bounded, and easiest to validate.
5. Image layering should wait for explicit product design and a separate planning task.

## Verification Baseline

The recent phase baseline includes:

- `node scripts/verify-canvas-crop.mjs`
- `node scripts/verify-canvas-outpaint.mjs`
- `node scripts/verify-image-redraw.mjs`
- `node scripts/verify-image-redraw-composite.mjs`
- `node scripts/verify-image-generation-stability.mjs`
- `node scripts/verify-canvas-image-source-stability.mjs`
- `node scripts/verify-visual-brief-agent.mjs`
- `node scripts/verify-visual-route-e2e.mjs`
- `node scripts/verify-canvas-agent-chat-persistence.mjs`
- `npm.cmd run verify:canvas-history`
- `npx.cmd eslint src/components/workflow/agent/use-codex-sidecar-agent.ts`
- `npm.cmd run lint` now passes fully after `8a1b13b`
- `npx.cmd tsc --noEmit`
- `npm.cmd run build`
- `git diff --check`
