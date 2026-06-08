# Workflow Canvas Performance Optimization Plan

## Goal

Make Minflow workflow canvas feel smooth with many image nodes and with the Agent panel open, while preserving existing canvas behavior.

This plan is intentionally phased. Each runtime phase must stay small, have a clear file whitelist, be verified independently, and be committed separately when it passes.

## Current Evidence

Phase 0 added a browser stress fixture to `scripts/verify-workflow-performance.mjs`.

Observed in the 80-image-node fixture:

- React Flow rendered only a visible subset of nodes, but the browser still requested all 80 original image URLs.
- Closed-Agent node drag produced visible long tasks and high frame gaps.
- Open-Agent pan and drag remained noticeably heavier than a smooth 60 FPS target.
- Asset/history API cache, pagination, thumbnail immutability, and visible React Flow render-window guards passed.

Conclusion: the smoothness issue is real. The first bottleneck to attack is image loading/rendering pressure, followed by Agent-side full-canvas scans and snapshot/history costs.

## Non-Goals

- Do not redesign the canvas UI.
- Do not move panels, toolbars, or core interactions.
- Do not change project document schema unless a later phase explicitly requires it.
- Do not change provider/API/model mapping.
- Do not change undo/redo semantics unless a later phase explicitly targets history.
- Do not block normal GPT/Agent answers when an optimization path is unavailable.

## Phase 0 - Measurement Baseline

Status: done.

Commit: `b96b455 Add workflow canvas performance stress verification`

Files:

- `scripts/verify-workflow-performance.mjs`

What it provides:

- 80 image-node fixture by default.
- Browser pan/zoom/drag metrics for closed-Agent and open-Agent states.
- Frame gap, long-task, rendered-node, and image-request diagnostics.
- Updated source guards for the current `canvas-shell` and `canvas-panels` layout.

## Phase 1 - Lazy Image Node Rendering

Owner area: `src/components/workflow/WorkflowNode.tsx`

Goal:

- Prevent CSS background images in image nodes from eagerly loading original images when React Flow temporarily mounts offscreen nodes.

Allowed files:

- `src/components/workflow/WorkflowNode.tsx`
- Focused tests or verification scripts only if needed.

Approach:

- Replace the main single-image node display from CSS `backgroundImage` to an equivalent `<img>` with `loading="lazy"` and `decoding="async"`.
- Preserve cover/center visual behavior.
- Keep node dimensions, toolbars, overlays, resize controls, and selection behavior unchanged.
- Do not touch Agent, persistence, history, or API code in this phase.

Validation:

- `git diff --check`
- `node --check` only for touched JS scripts if any.
- `npx.cmd tsc --noEmit`
- `npm.cmd run lint`
- `npm.cmd run verify:workflow-performance`
- `node scripts\verify-workflow-performance.mjs --fixture --browser`

Success signal:

- No behavior regressions.
- Browser stress report should show fewer original image requests during initial image-node render, or at minimum no worse frame/long-task metrics.

## Phase 2 - Agent Image Reference Throttling

Owner areas:

- `src/components/workflow/canvas-operations/use-canvas-agent-image-references.ts`
- `src/components/workflow/AssistantPanel.tsx`
- `src/components/workflow/agent/*` only if strictly needed.

Goal:

- Reduce full-canvas image reference work when the Agent panel is closed or when no user action needs image references.

Approach:

- Gate expensive reference derivation behind Agent-open or explicit image-reference intent.
- Memoize stable node image metadata by node id and image artifact id.
- Keep GPT-first behavior. A disabled optimization must not block ordinary chat.

Validation:

- Browser stress with Agent closed/open.
- Agent basic send/open/close smoke check.
- Existing workflow performance verification.

## Phase 3 - Node Render Memoization And Drag Hygiene

Owner areas:

- `src/components/workflow/WorkflowNode.tsx`
- `src/components/workflow/canvas-interactions/use-node-dragging.ts`
- `src/components/workflow/canvas-shell/CanvasStage.tsx` only if needed.

Goal:

- Reduce React work during pan/zoom/drag.

Approach:

- Memoize `WorkflowNode` with a narrow comparator.
- Avoid unstable props/state churn while dragging.
- Consider drag-time visual simplification only if it can be behavior-equivalent and unobtrusive.

Validation:

- Browser stress metrics.
- Canvas drag/copy/paste checks.
- History verification if node drag commits are touched.

## Phase 4 - Snapshot And Persistence Cost Control

Owner areas:

- `src/components/workflow/canvas-state/`
- `src/components/workflow/canvas-persistence/`
- `src/components/workflow/workflow-data.ts`

Goal:

- Reduce clone/stringify work for large node sets.

Approach:

- Audit `structuredClone`, full snapshot capture, autosave serialization, and undo stack size.
- Keep pan/zoom out of undo.
- Do not change document schema without a separate migration plan.

Validation:

- `npm.cmd run verify:canvas-history`
- Workflow performance verification.
- Browser save/load smoke check.

## Phase 4B - Save Scheduling And Queueing

Status: done.

Owner area:

- `src/components/workflow/canvas-persistence/`

Goal:

- Reduce save-trigger jank when the canvas is busy.
- Prevent overlapping project saves from stacking up on the client.

Approach:

- Move autosave to an idle-scheduled debounce.
- Keep only the latest pending project save while a save is in flight.
- Keep document schema and history semantics unchanged.

Validation:

- `npx.cmd tsc --noEmit`
- `npm.cmd run lint`
- `node scripts\\verify-canvas-project-persistence.mjs`
- `npm.cmd run verify:canvas-history`
- `npm.cmd run verify:workflow-performance:live`

## Phase 5 - Minimap And Heavy Overlay Budget

Owner area:

- `src/components/workflow/canvas-shell/CanvasStage.tsx`

Goal:

- Ensure minimap and overlays do not become dominant costs with many nodes.

Approach:

- Measure minimap cost separately before changing defaults.
- Consider delayed/minimized minimap rendering only if metrics show clear benefit.

Validation:

- Browser stress.
- Manual/automated check that minimap visibility behavior remains acceptable.

## Rules For Continuing

- Start every phase from a clean worktree.
- Create a project save before runtime canvas changes.
- Keep each phase scoped and commit it separately after validation.
- Stop and ask Min only for product choices, unclear regressions, or changes outside the current phase.
