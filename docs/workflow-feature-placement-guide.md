# Workflow Feature Placement Guide

This guide is the placement rule for future Minflow canvas features.

Goal:

> New canvas features must go to their feature home. `WorkflowCanvas.tsx` stays a shell/orchestrator.

Read this guide before implementing any new canvas feature, workflow feature, image operation, Agent canvas adapter, or canvas UI change.

## Required Pre-Work

Before changing code for a new canvas feature:

1. Read `AGENTS.md`.
2. Read `docs/workflow-feature-placement-guide.md`.
3. Read `docs/workflow-canvas-refactor-closeout-report.md`.
4. Check `git status --short`.
5. Identify the feature category and target directory before editing files.
6. Classify whether the feature is shared Web/Desktop behavior, Web-only behavior, or Desktop-only behavior.

If the feature does not fit one category cleanly, split it into smaller phases instead of placing everything in one file.

## Web / Desktop Parity Rule

Minflow ships as both a Web app and a Tauri/WebView2 desktop app. A workflow feature is not done just because one runtime works.

Default rule:

- Shared canvas, Agent, image, history, persistence, provider, settings, and media-reference behavior must be implemented once where practical, then consumed by both runtimes.
- Platform-specific code should be a thin adapter around shared behavior. Web adapters may handle browser/Next constraints; desktop adapters may handle Tauri/Rust/local filesystem constraints.
- If Web and desktop must keep separate implementations, changes to one side must include a parity check against the other side before completion.
- User-visible behavior, payload shape, limits, fallback behavior, error semantics, and persistence semantics should stay equivalent unless the task explicitly approves a platform-specific difference.
- A platform-specific difference must be named in the implementation notes and final response, with the reason and the unaffected shared behavior stated clearly.

For example, if a Codex reference image limit or compression strategy changes in the Tauri Rust runtime, the Web/Node Codex runtime must be checked in the same phase. If only one side is changed, the work remains incomplete unless the final response explicitly calls out the gap.

## Placement Map

| Feature type | Primary home | Notes |
| --- | --- | --- |
| Canvas shell, top bar, controls, overlays, modals, root stage composition | `src/components/workflow/canvas-shell/` | Keep UI composition explicit. Do not put feature logic here. |
| Canvas state actions, snapshots, history, undo/redo, selection state application | `src/components/workflow/canvas-state/` | Preserve history and selection semantics. Run history verification for behavior changes. |
| Low-level pure helpers, defaults, node sizing/snap input, object URL registry | `src/components/workflow/canvas-core/` | Prefer pure functions and narrow helper contracts. |
| Project save/load, hydration, import/export, server/local fallback, auto-save | `src/components/workflow/canvas-persistence/` | Do not change document schema casually. Do not touch `.minflow-data` or secrets. |
| Asset/history panels, asset creation dialogs, modal list state, batch panel actions | `src/components/workflow/canvas-panels/` | Do not change API response shape or asset/history service semantics without a scoped phase. |
| Pointer interactions, drag/drop, image input, selection drag, node drag, group drag, edge connections, context menus, shortcuts, pane click | `src/components/workflow/canvas-interactions/` | Verify canvas interaction behavior. Keep pan/zoom out of undo history unless explicitly required. |
| Canvas operations, workflow checks, generated result commits, image insert, node params, operation runners, Codex canvas image flows | `src/components/workflow/canvas-operations/` | Runners orchestrate existing executors; keep provider/API/model mapping out unless explicitly scoped. |
| Crop implementation | `src/components/workflow/crop/` | Command/executor/dry-run/overlay/geometry for crop only. |
| Outpaint/expand implementation | `src/components/workflow/expand/` | Command/executor/dry-run/overlay/geometry for outpaint only. |
| Redraw/inpaint implementation | `src/components/workflow/redraw/` | Command/executor/overlay/mask/context for redraw only. |
| Image generation implementation | `src/components/workflow/generation/` | Command/executor/dry-run/operation for generation only. |
| Agent UI, Agent message/composer/controller internals | `src/components/workflow/agent/` | Canvas may expose adapters, but do not turn canvas shell work into Agent optimization. |
| Provider, model resolver, API settings, model mapping, secret-bearing calls | API/lib layer, not canvas shell | Treat as a high-risk scoped phase. Do not fold into canvas feature work. |

## WorkflowCanvas Allowed Surface

`src/components/workflow/WorkflowCanvas.tsx` may:

- Mount `ReactFlowProvider`.
- Own the React Flow state entry.
- Compose top-level hooks.
- Pass explicit props to `CanvasStage` and `CanvasOverlays`.
- Keep small shell glue that coordinates already-extracted hooks.

`WorkflowCanvas.tsx` must not:

- Implement a new feature directly.
- Grow new modal, panel, menu, or toolbar internals.
- Own new asset/history/persistence logic.
- Own new drag/selection/edge/node interaction internals.
- Own new image operation runners or executor logic.
- Own new Agent behavior, provider logic, API request semantics, or model mapping.
- Hide large behavior changes inside prop-builder wrappers just to reduce visible line count.

## New Feature Checklist

For every new canvas feature, answer these before editing:

1. What category does this feature belong to?
2. Which existing directory owns that category?
3. Is the feature pure helper, hook, UI component, runner, executor, or API/lib work?
4. What is the smallest public interface `WorkflowCanvas.tsx` needs to call?
5. Does it touch history / undo / redo?
6. Does it touch selection / overlay / notice?
7. Does it touch provider / API / model mapping / request payloads?
8. Does it touch Agent behavior?
9. Is this behavior shared by Web and desktop, or intentionally platform-specific?
10. If there are Web and desktop runtime implementations, which matching files or adapters must be checked together?
11. Which existing verification scripts should run for Web, desktop, or both?
12. Which old path must continue working if this new ability fails or is disabled?

If items 5-8 are yes, treat the task as high risk and use a separate phase.

## Phase Rules For New Features

Use a separate phase when a feature:

- Touches more than one major area.
- Changes API request/response shape.
- Changes provider/model mapping.
- Changes history / undo / redo semantics.
- Changes selection / overlay / notice semantics.
- Changes Agent behavior.
- Adds a new operation runner or executor path.
- Needs browser verification to prove behavior.

Small helpers can be batched only when they are pure, low-risk, and share the same owner directory.

## Validation Guide

Minimum for docs-only placement changes:

```bash
git diff --check
git status --short
```

Minimum for runtime TypeScript changes:

```bash
git diff --check
npx.cmd tsc --noEmit
npm.cmd run lint
```

If canvas history, selection, drag, edge, persistence, image source, or operation runner behavior changes, add the relevant project scripts:

```bash
npm.cmd run verify:canvas-history
node scripts\verify-canvas-project-persistence.mjs
node scripts\verify-canvas-image-source-stability.mjs
node scripts\verify-workflow-canvas-closeout-audit.mjs
node scripts\verify-workflow-canvas-executor-boundaries.mjs
```

For UI or real interaction changes, use browser automation after script validation.

For shared Web/Desktop behavior, validation must cover both sides where relevant:

```bash
npx.cmd tsc --noEmit
npm.cmd run lint
npm.cmd run build
npm.cmd run tauri:check
```

Then add the narrow feature-specific scripts for the changed area, such as Web adapter checks, Tauri adapter checks, release smoke checks, canvas history checks, media/image-source checks, or browser automation. If one side cannot be verified automatically, call that out explicitly instead of claiming parity.

## Default Decision

When unsure, do not put the feature in `WorkflowCanvas.tsx`.

Choose the narrowest owner directory, expose a small hook/helper/component API, and leave `WorkflowCanvas.tsx` as the shell that wires it together.
