# WorkflowCanvas Refactor Status

本文件记录当前 `WorkflowCanvas.tsx` 瘦身工作的进度。

核心方向：

> WorkflowCanvas 只做画布壳子，功能各回各家。

每次继续本工作流前，先读取：

1. `AGENTS.md`
2. `docs/workflow-canvas-refactor-plan.md`
3. `docs/workflow-canvas-refactor-status.md`

## Current State

当前 Phase：Phase 2 - Extract Canvas Shell

当前状态：

- 已抽离低风险 UI 子组件。
- 已抽离 React Flow 画布舞台到 `CanvasStage.tsx`。
- 未修改画布行为。
- 未修改 operation / executor。
- 未修改 history / undo / redo。
- 未修改 selection / drag 逻辑。
- 不触碰 Agent / provider / API。

当前基线：

- `src/components/workflow/WorkflowCanvas.tsx` 当前约 9128 行。
- `src/components/workflow/canvas-shell/CanvasStage.tsx` 当前约 206 行。
- 已有 `crop/`、`expand/`、`redraw/`、`generation/` executor / operation 初步拆分。
- `WorkflowCanvas.tsx` 仍承担 shell、UI、状态协调、资源、历史、保存、交互和图片操作调度等大量职责。

## Current Phase Whitelist

Phase 2 允许修改：

- `docs/workflow-canvas-refactor-status.md`
- `src/components/workflow/WorkflowCanvas.tsx`
- `src/components/workflow/canvas-shell/*`

Phase 2 禁止修改：

- `src/lib/**`
- `src/app/api/**`
- operation / executor 文件
- Agent 文件
- API route
- history 实现
- selection / drag 逻辑
- persistence 语义

## Current Phase Acceptance

Phase 2 完成标准：

- React Flow stage 从 `WorkflowCanvas.tsx` 移出。
- `CanvasStage.tsx` 独立承载 React Flow、group frame / toolbar、snap guides、background、minimap。
- 组件 props 保持显式。
- 不改变 state / operation / history / persistence 语义。
- Phase 2 验证通过。

## Next Phase

下一 Phase：Phase 3 - Extract Canvas State And History Boundary

目标：

- 把 nodes / edges / groups / asset refs / snapshot / history commit 收拢到稳定 hook 或 controller。
- 保持 undo / redo、selection、history commit 行为等价。
- 不触碰 Agent / provider / API。

Phase 3 白名单：

- `docs/workflow-canvas-refactor-status.md`
- `src/components/workflow/WorkflowCanvas.tsx`
- `src/components/workflow/canvas-shell/*`
- `src/components/workflow/canvas-state/*`
- `src/components/workflow/canvas-core/*`

Phase 3 验证：

```bash
git diff --check
npx.cmd tsc --noEmit
npm.cmd run lint
npm.cmd run verify:canvas-history
node scripts/verify-workflow-canvas-closeout-audit.mjs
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
- `WorkflowCanvas.tsx` 从约 9928 行降到约 9165 行（以 Node 换行统计为准）。
- 未移动 `TopBar` / API settings 区块；该区块包含服务端保存和本地草稿状态，不作为 Phase 1 第一刀处理。

验证结果：

- `git diff --check` 通过。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `node scripts/verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts/verify-workflow-canvas-executor-boundaries.mjs` 通过。

下一步：

- 进入 Phase 2 - Extract Canvas Shell。

### Phase 2 - Extract Canvas Shell

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-shell/CanvasStage.tsx`。
- `CanvasStage` 独立承载 React Flow stage、group frame、group toolbar、multi-select toolbar、snap guides、background 和 minimap。
- `WorkflowCanvas.tsx` 保留状态入口、事件来源、history / notice / overlay / persistence 调度，不把执行链路迁入 stage。
- `WorkflowCanvas.tsx` 从约 9165 行降到约 9128 行。
- `CanvasStage.tsx` 当前约 206 行。
- 未修改 operation / executor。
- 未修改 history / undo / redo。
- 未修改 selection / drag 行为。
- 未触碰 Agent / provider / API。

验证结果：

- `git diff --check` 通过。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `node scripts/verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts/verify-workflow-canvas-executor-boundaries.mjs` 通过。
- `http://127.0.0.1:3020/studio/workflow` HTTP 200，包含 Next app marker。

下一步：

- 等 Min 确认后进入 Phase 3 - Extract Canvas State And History Boundary。
