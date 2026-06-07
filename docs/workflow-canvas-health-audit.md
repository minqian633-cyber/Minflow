# WorkflowCanvas Health Audit

Date: 2026-06-07

Audit scope:

- `src/components/workflow/WorkflowCanvas.tsx`
- Canvas feature placement boundaries
- WorkflowCanvas closeout and executor boundary scripts
- Canvas history, persistence, assets, groups, node snapping, image source stability
- Browser smoke for the current production build

This audit did not make runtime code changes.

## Summary

Result: pass.

No production canvas issue was found. `WorkflowCanvas.tsx` remains in shell/orchestrator shape and did not regain direct feature implementation responsibilities.

One stale verifier assertion was found and fixed:

- `scripts/verify-canvas-groups.mjs` still checked `.react-flow__node` in `WorkflowCanvas.tsx`.
- The actual behavior now lives in `src/components/workflow/canvas-interactions/use-selection-drag.ts`.
- The assertion was kept and retargeted to the new owner file instead of being removed.

## Structure Findings

| Check | Result |
| --- | --- |
| `WorkflowCanvas.tsx` line count | 1136 |
| Direct embedded UI imports in `WorkflowCanvas.tsx` | none |
| Direct crop/outpaint/redraw/generation executor imports in `WorkflowCanvas.tsx` | none |
| Direct API/fetch calls in `WorkflowCanvas.tsx` | none |
| Remaining model resolver helpers in `WorkflowCanvas.tsx` | present, intentionally left as high-risk provider/model boundary |
| Feature-home imports in `WorkflowCanvas.tsx` | present as shell hook/component wiring |
| `WorkflowCanvas` closeout audit | passed |
| Executor boundary audit | passed |

Remaining intentional boundaries:

- model resolver helpers
- Agent controller injection
- explicit `CanvasStage` / `CanvasOverlays` props
- shell orchestration owned by `WorkflowCanvas.tsx`

These should not be moved by default. Future work should follow `docs/workflow-feature-placement-guide.md`.

## Validation Results

Passed:

- `git diff --check`
- `npx.cmd tsc --noEmit`
- `npm.cmd run lint`
- `npm.cmd run build`
- `npm.cmd run verify:canvas-history`
- `node scripts\verify-canvas-project-persistence.mjs`
- `node scripts\verify-canvas-image-source-stability.mjs`
- `node scripts\verify-workflow-canvas-closeout-audit.mjs`
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs`
- `node scripts\verify-canvas-assets.mjs`
- `node scripts\verify-canvas-groups.mjs`
- `npm.cmd run verify:node-snapping`

Browser smoke:

- Temporary server: `http://127.0.0.1:3021/canvas/project/codex-phase7d-smoke`
- HTTP status: 200
- `.react-flow`: present
- `.react-flow__pane`: present
- `[data-theme="dark"]`: present
- `button[aria-label*="Workflow Agent"]`: clickable
- `.mf-agent-panel`: present after click
- console error count: 0

## Notes

The first `node scripts\verify-canvas-groups.mjs` run failed because the verifier was stale after the refactor:

- expected old location: `WorkflowCanvas.tsx`
- current location: `canvas-interactions/use-selection-drag.ts`

After retargeting the assertion, the verifier passed. This is an audit-tool update, not a runtime behavior change.

## Conclusion

The WorkflowCanvas slimming work is healthy.

Default recommendation:

- Do not continue splitting `WorkflowCanvas.tsx` for line count alone.
- Use `docs/workflow-feature-placement-guide.md` for all future canvas features.
- Open a new scoped workstream before touching model resolver, Agent controller, API/provider mapping, history semantics, selection semantics, overlay behavior, or shell relocation.
