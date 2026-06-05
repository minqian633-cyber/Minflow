# WorkflowCanvas Refactor Status

本文件记录当前 `WorkflowCanvas.tsx` 瘦身工作的进度。

核心方向：

> WorkflowCanvas 只做画布壳子，功能各回各家。

每次继续本工作流前，先读取：

1. `AGENTS.md`
2. `docs/workflow-canvas-refactor-plan.md`
3. `docs/workflow-canvas-refactor-status.md`

## Current State

当前 Phase：Phase 0 - Baseline And Guardrails

当前状态：

- 只创建规划文档。
- 不修改运行时代码。
- 不修改 `WorkflowCanvas.tsx`。
- 不触碰 Agent / provider / API。

当前基线：

- `src/components/workflow/WorkflowCanvas.tsx` 当前约 9928 行。
- 已有 `crop/`、`expand/`、`redraw/`、`generation/` executor / operation 初步拆分。
- `WorkflowCanvas.tsx` 仍承担 shell、UI、状态协调、资源、历史、保存、交互和图片操作调度等大量职责。

## Current Phase Whitelist

Phase 0 允许修改：

- `docs/workflow-canvas-refactor-plan.md`
- `docs/workflow-canvas-refactor-status.md`

Phase 0 禁止修改：

- `src/components/workflow/WorkflowCanvas.tsx`
- `src/components/workflow/**`
- `src/lib/**`
- `src/app/api/**`
- 任何运行时代码

## Current Phase Acceptance

Phase 0 完成标准：

- 主规划文档存在。
- 状态文档存在。
- 未修改运行时代码。
- `git diff --check` 通过。
- `git status --short` 已汇报。

## Next Phase

下一 Phase：Phase 1 - Extract Presentational UI

目标：

- 只抽离 `WorkflowCanvas.tsx` 内部低风险 UI 子组件。
- 不改 UI 行为。
- 不碰 history / undo / redo。
- 不碰 selection / drag。
- 不碰 Crop / Outpaint / Redraw / Image Generation runner。
- 不碰 Agent / provider / API。

Phase 1 候选拆出：

- `TopBar`
- `CanvasControls`
- `CanvasSnapGuides`
- `CanvasLayoutMenuButton`
- `CanvasFloatingToolbar`
- `CanvasMultiSelectToolbar`
- `CanvasGroupFrame`
- `CanvasGroupToolbar`
- `AddCanvasAssetsDialog`
- `EmptyState`
- `PromptPanelAnchor`
- `ImageNodeContextMenu`

Phase 1 白名单：

- `src/components/workflow/WorkflowCanvas.tsx`
- `src/components/workflow/canvas-shell/*`
- `src/components/workflow/canvas-panels/AddCanvasAssetsDialog.tsx`

Phase 1 验证：

```bash
git diff --check
npx.cmd tsc --noEmit
npm.cmd run lint
node scripts/verify-workflow-canvas-closeout-audit.mjs
node scripts/verify-workflow-canvas-executor-boundaries.mjs
```

## Phase Log

### Phase 0 - Baseline And Guardrails

状态：complete

本阶段只创建文档，不改运行时代码。

完成结果：

- 新增 `docs/workflow-canvas-refactor-plan.md`。
- 新增 `docs/workflow-canvas-refactor-status.md`。
- 未修改运行时代码。
- 未修改 `WorkflowCanvas.tsx`。
- `git diff --check` 已通过。
- `git status --short` 仅显示本阶段两个新增文档。

下一步：

- Min 确认后进入 Phase 1。
- Phase 1 只抽离低风险 UI 子组件。
