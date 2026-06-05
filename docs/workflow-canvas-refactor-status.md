# WorkflowCanvas Refactor Status

本文件记录当前 `WorkflowCanvas.tsx` 瘦身工作的进度。

核心方向：

> WorkflowCanvas 只做画布壳子，功能各回各家。

每次继续本工作流前，先读取：

1. `AGENTS.md`
2. `docs/workflow-canvas-refactor-plan.md`
3. `docs/workflow-canvas-refactor-status.md`

## Current State

当前 Phase：Phase 1 - Extract Presentational UI

当前状态：

- 已抽离低风险 UI 子组件。
- 未修改画布行为。
- 未修改 operation / executor。
- 未修改 history / undo / redo。
- 未修改 selection / drag 逻辑。
- 不触碰 Agent / provider / API。

当前基线：

- `src/components/workflow/WorkflowCanvas.tsx` 当前约 9928 行。
- 已有 `crop/`、`expand/`、`redraw/`、`generation/` executor / operation 初步拆分。
- `WorkflowCanvas.tsx` 仍承担 shell、UI、状态协调、资源、历史、保存、交互和图片操作调度等大量职责。

## Current Phase Whitelist

Phase 1 允许修改：

- `docs/workflow-canvas-refactor-status.md`
- `src/components/workflow/WorkflowCanvas.tsx`
- `src/components/workflow/canvas-shell/*`
- `src/components/workflow/canvas-panels/AddCanvasAssetsDialog.tsx`

Phase 1 禁止修改：

- `src/lib/**`
- `src/app/api/**`
- operation / executor 文件
- Agent 文件
- API route
- history 实现
- selection / drag 逻辑

## Current Phase Acceptance

Phase 1 完成标准：

- UI 子组件从 `WorkflowCanvas.tsx` 移出。
- 组件 props 保持显式。
- 没有行为逻辑迁移。
- Phase 1 验证通过。

## Next Phase

下一 Phase：Phase 2 - Extract Canvas Shell

目标：

- 把主 JSX 和 React Flow stage 从 `WorkflowCanvas.tsx` 拆出。
- 创建 `WorkflowCanvasShell.tsx` / `CanvasStage.tsx` 等 shell 组件。
- 不改变 state 语义。
- 不改变 operation 调度。
- 不改变 history 提交逻辑。
- 不改变 persistence 逻辑。

Phase 2 白名单：

- `src/components/workflow/WorkflowCanvas.tsx`
- `src/components/workflow/canvas-shell/*`

Phase 2 验证：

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

### Phase 1 - Extract Presentational UI

状态：complete

完成结果：

- 抽离 `CanvasControls`、`CanvasSnapGuides`、`CanvasLayoutMenuButton`、`CanvasFloatingToolbar`、`CanvasMultiSelectToolbar`、`CanvasGroupFrame`、`CanvasGroupToolbar` 到 `src/components/workflow/canvas-shell/CanvasToolbarComponents.tsx`。
- 抽离 `EmptyState` 到 `src/components/workflow/canvas-shell/EmptyState.tsx`。
- 抽离 `PromptPanelAnchor` 到 `src/components/workflow/canvas-shell/PromptPanelAnchor.tsx`。
- 抽离 `ImageNodeContextMenu` 到 `src/components/workflow/canvas-shell/ImageNodeContextMenu.tsx`。
- 抽离 `AddCanvasAssetsDialog` 及其公开类型到 `src/components/workflow/canvas-panels/AddCanvasAssetsDialog.tsx`。
- 抽离 zoom / theme / focus 常量到 `src/components/workflow/canvas-shell/canvas-view-constants.ts`。
- `WorkflowCanvas.tsx` 从约 9928 行降到约 8364 行。
- 未移动 `TopBar` / API settings 区块；该区块包含服务端保存和本地草稿状态，不作为 Phase 1 第一刀处理。

验证结果：

- `git diff --check` 通过。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `node scripts/verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts/verify-workflow-canvas-executor-boundaries.mjs` 通过。

下一步：

- 进入 Phase 2 - Extract Canvas Shell。
