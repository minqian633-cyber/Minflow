# WorkflowCanvas Refactor Closeout Report

Date: 2026-06-07

Core direction:

> WorkflowCanvas only acts as the canvas shell; each feature lives in its own module.

## Final State

- `src/components/workflow/WorkflowCanvas.tsx`: 1136 lines.
- Current shape: shell/orchestrator, not a feature implementation bucket.
- It still owns React Flow state entry, top-level hook composition, provider wrapping, runner injection, and root JSX composition.
- It no longer directly owns large embedded UI components, asset/history panel implementation, persistence implementation, selection/drag/edge internals, node image actions, or image operation runner internals.

This is a practical closeout, not a line-count trick. Further default splitting would mostly move shell props around or touch high-risk model/Agent boundaries.

## Directory Responsibilities

| Area | Responsibility |
| --- | --- |
| `WorkflowCanvas.tsx` | React Flow provider entry, canvas shell orchestration, top-level state entry, hook wiring, and root `CanvasStage` / `CanvasOverlays` composition. |
| `canvas-shell/` | Stage rendering, top bar, controls, overlays, notice/view preferences, runtime refs, viewport actions, node/edge type registration, and shell UI actions. |
| `canvas-core/` | Pure canvas defaults and low-level helpers: snapshots, node snap input, node param helpers, object URL registry, and layout constants. |
| `canvas-state/` | Controlled state actions for snapshot access, history actions, and selection state application. |
| `canvas-persistence/` | Workflow document building, hydration, save/load, project creation/deletion/import, server/local fallback, and auto-save wiring. |
| `canvas-panels/` | Asset/history panel state, modal refresh, asset creation dialog, and asset/history actions. |
| `canvas-interactions/` | Pointer, drag/drop, image input, selection drag, node drag, group drag, edge connections/mutations, context menus, shortcuts, pane click, and canvas focus actions. |
| `canvas-operations/` | Operation runners/actions and payload helpers for add-node, node params, node image actions, image insert, crop/outpaint/redraw/generation runners, Visual Reverse, detail-page generation, Codex canvas image flows, workflow checks, and result commits. |
| `crop/`, `expand/`, `redraw/`, `generation/` | Domain operation executors, dry-runs, geometry, overlays, command contracts, and operation-specific builders. |
| `agent/` | Agent UI/controller support. This refactor only moved canvas-side image reference adaptation when explicitly approved; it did not optimize Agent routing or provider behavior. |

## Remaining Boundaries

These are intentionally not moved by default:

- Model resolver helpers in `WorkflowCanvas.tsx` (`findApiSettingsDefaultModel`, `getReasoningModelId`, `getReasoningModelConfigId`, `getImageModelId`, `getImageModelConfigId`): real logic, but tied to provider/model mapping.
- Agent controller injection in `WorkflowCanvas.tsx`: shell glue for `useWorkflowAgent`, but touching it can affect Agent behavior.
- Full `WorkflowCanvasInner` relocation into `canvas-shell/WorkflowCanvasShell.tsx`: would make the filename smaller, but mainly moves the shell orchestrator as a block. Do only if the product goal is explicitly "tiny WorkflowCanvas file", not because it reduces coupling.
- `CanvasStage` / `CanvasOverlays` prop objects: long but explicit. Hiding them in prop builders would reduce visible lines without reducing actual coupling.

## Validation Summary

Last runtime-code Phase with full validation: Phase 11V.

Passed in Phase 11V:

- `git diff --check`
- `npx.cmd tsc --noEmit`
- `npm.cmd run lint`
- `npm.cmd run build`
- `npm.cmd run verify:canvas-history`
- `node scripts\verify-canvas-project-persistence.mjs`
- `node scripts\verify-canvas-image-source-stability.mjs`
- `node scripts\verify-workflow-canvas-closeout-audit.mjs`
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs`
- Playwright smoke on `http://127.0.0.1:3021/canvas/project/codex-phase7d-smoke`: HTTP 200, `.react-flow`, `.react-flow__pane`, `data-theme="dark"`, `.mf-agent-panel`, console error count 0.

Docs-only closeout phases after that used docs validation only:

- `git diff --check`
- `git status --short`

## Phase Commit Ledger

| Phase | Commit | Result |
| --- | --- | --- |
| Phase 0 | `2a5dff7` | Added refactor plan and status guardrails. |
| Phase 1 | `00e639c` | Extracted WorkflowCanvas UI components. |
| Phase 2 | `48a92a2` | Extracted canvas stage. |
| Phase 3 | `1cd1692` | Extracted canvas snapshot controller. |
| Phase 4 | `347ebfc` | Extracted canvas asset/history panels. |
| Phase 5A | `b9c3f98` | Extracted workflow document hydration. |
| Phase 5B | `f2b98dd` | Extracted canvas persistence hook. |
| Phase 6A | `d9ec544` | Extracted canvas shortcuts hook. |
| Phase 6B | `270415f` | Extracted edge connection hook. |
| Phase 6C | `1c25ba7` | Extracted canvas group dragging hook. |
| Phase 6D | `c1d344d` | Extracted canvas selection drag hook. |
| Phase 6E | `423332a` | Extracted node dragging hook. |
| Phase 6F | `e386587` | Extracted edge mutation hook. |
| Phase 7A | `0de1291` | Extracted image crop runner. |
| Phase 7B | `8f5c2bb` | Extracted image outpaint runner. |
| Phase 7C | `e4474b1` | Extracted image redraw runner. |
| Phase 7D | `f4887d0` | Extracted image generation runner. |
| Phase 8 | `82a36d1` | Closed first workflow canvas refactor audit. |
| Phase 9A | `c893bb9` | Extracted canvas top bar. |
| Phase 9B | `a18e3c3` | Extracted canvas asset/history actions. |
| Phase 9C | `f7078eb` | Extracted canvas image input actions. |
| Phase 9D | `3817d41` | Extracted canvas project actions. |
| Phase 9E | `c169d20` | Extracted detail workflow actions. |
| Phase 9F | `8dec409` | Extracted Codex image placeholder actions. |
| Phase 9G | `836ed1c` | Extracted node image actions. |
| Phase 9H | `9df1e82` | Extracted generated image result commit. |
| Phase 9I | `d0bdfe0` | Extracted canvas group actions. |
| Phase 9J | `e2e0479` | Extracted Visual Reverse input helpers. |
| Phase 9K | `5001208` | Extracted detail page generation helpers. |
| Phase 9L | `e079eb1` | Extracted model reference image helpers. |
| Phase 9M | `a6c4f2b` | Extracted canvas node snap input. |
| Phase 9N | `33f5df9` | Extracted image context menu actions. |
| Phase 9O | `598fc54` | Extracted workflow node result helpers. |
| Phase 9P | `69ef2d4` | Extracted Codex reference image helpers. |
| Phase 9Q | `46fc9fc` | Extracted workflow run state helpers. |
| Phase 9R | `0f58f31` | Extracted canvas asset drag helpers. |
| Phase 9S | `ef56769` | Extracted workflow node param helpers. |
| Phase 9T | `3fc0ec2` | Extracted Codex canvas image event helpers. |
| Phase 9U | `7968920` | Extracted canvas editable target helpers. |
| Phase 9V | `6ab4f6a` | Extracted image generation request helpers. |
| Phase 9W | `2eaa7ac` | Extracted workflow node event contracts. |
| Phase 9X | `1078f87` | Extracted workflow connection edge renderer. |
| Phase 9Y | `645b3e3` | Extracted Visual Reverse prompt constant. |
| Phase 9Z | `50ebc36` | Extracted workflow node types. |
| Phase 10A | `65d10ff` | Extracted workflow canvas defaults. |
| Phase 10B | `7268865` | Extracted canvas view styling helpers. |
| Phase 10C | `1dc71f7` | Extracted asset creation stats helper. |
| Phase 10D | `630e7b5` | Extracted canvas group view state helper. |
| Phase 10E | `bfd6958` | Extracted image edit context state helper. |
| Phase 10F | `465916c` | Extracted redraw result position helper. |
| Phase 10G | `1906d5d` | Extracted workflow check issue mapping helper. |
| Phase 10H | `2ce10f8` | Extracted workflow check run target helper. |
| Phase 10I | `79594ed` | Extracted send-image-to-canvas payload helpers. |
| Phase 10J | `bb79e68` | Extracted media node payload helper. |
| Phase 10K | `59fa5d4` | Extracted Codex generated image payload helper. |
| Phase 10L | `94dbd82` | Extracted Codex API image payload helper. |
| Phase 10M | `8bcc882` | Extracted Visual Reverse payload helpers. |
| Phase 10N | `fbec794` | Extracted detail page result payload helpers. |
| Phase 10O | `b7ebab0` | Extracted detail page input collection helpers. |
| Phase 10P | `6919bc0` | Extracted detail page generation runner. |
| Phase 10Q | `91aaeaa` | Extracted Visual Reverse runner. |
| Phase 10R | `bbb8d14` | Extracted canvas image insert actions. |
| Phase 10S | `201e75a` | Extracted Codex generated image insert actions. |
| Phase 10T | `f874ebf` | Extracted Codex API image generation runner. |
| Phase 10U | `15e92d4` | Extracted canvas asset creation dialog actions. |
| Phase 10V | `a1a2c7b` | Extracted image edit mode actions. |
| Phase 10W | `e635369` | Extracted workflow check actions. |
| Phase 10X | `3fd386e` | Extracted canvas image focus actions. |
| Phase 10Y | `5b8d792` | Extracted pane click actions. |
| Phase 10Z | `866d8e3` | Extracted canvas selection actions. |
| Phase 11A | `a61670b` | Extracted add node actions. |
| Phase 11B | `d22e315` | Extracted node param actions. |
| Phase 11C | `a7e6729` | Extracted canvas drop actions. |
| Phase 11D | `082c247` | Extracted workflow document builder. |
| Phase 11E | `e5d196f` | Extracted workflow node event listeners. |
| Phase 11F | `87d6a49` | Extracted canvas view preferences. |
| Phase 11G | `b9c98ea` | Extracted canvas shell maintenance hooks. |
| Phase 11H | `b0352bf` | Extracted canvas notice hook. |
| Phase 11I | `325a85d` | Extracted canvas menu actions. |
| Phase 11J | `02c7de6` | Extracted canvas shell UI actions. |
| Phase 11K | `31dfce1` | Extracted canvas viewport actions. |
| Phase 11L | `a5c5de1` | Moved detail page image URL helper. |
| Phase 11M | `dc5f275` | Extracted canvas node view state. |
| Phase 11N | `e065153` | Extracted canvas group view state. |
| Phase 11O | `6ed370e` | Extracted canvas runtime refs. |
| Phase 11P | `679679c` | Extracted canvas runtime ref sync. |
| Phase 11Q | `3e1cae3` | Extracted canvas snapshot accessors. |
| Phase 11R | `e640b5c` | Extracted canvas history actions. |
| Phase 11S | `9d81c5c` | Extracted canvas overlays layer. |
| Phase 11T | `2cfe056` | Extracted workflow image source stabilizer. |
| Phase 11U | `4154003` | Extracted canvas Agent image references. |
| Phase 11V | `00925de` | Moved AssistantPanel JSX into CanvasOverlays. |
| Phase 11W | `65344af` | Audited WorkflowCanvas closeout risk. |

Supporting validation commits during the same stream:

- `5da0cd1` updated the canvas group verifier.

## Manual Check Points

No manual UI check is required for this docs-only closeout report.

Manual review is recommended before any future work that touches:

- provider/model mapping
- Agent controller behavior
- actual API routes or request payload semantics
- history / undo / redo semantics
- selection, overlay, or notice behavior
- a large whole-file relocation of `WorkflowCanvasInner`

## Recommended Next Step

Treat the current WorkflowCanvas slimming stream as closed.

Future changes should be new, explicitly scoped workstreams:

- `Model Resolver Extraction` if Min explicitly wants model mapping helpers moved.
- `Agent Controller Boundary` if Min wants Agent wiring split separately.
- `WorkflowCanvas Filename Shell Move` if Min wants `WorkflowCanvas.tsx` itself to become tiny, with clear acceptance that the shell orchestrator moves to another file.
