# WorkflowCanvas Refactor Status

本文件记录当前 `WorkflowCanvas.tsx` 瘦身工作的进度。

核心方向：

> WorkflowCanvas 只做画布壳子，功能各回各家。

每次继续本工作流前，先读取：

1. `AGENTS.md`
2. `docs/workflow-canvas-refactor-plan.md`
3. `docs/workflow-canvas-refactor-status.md`

## Current State

当前 Phase：Phase 3 - Extract Canvas State And History Boundary

当前状态：

- 已抽离低风险 UI 子组件。
- 已抽离 React Flow 画布舞台到 `CanvasStage.tsx`。
- 已抽离 snapshot / history commit 入口到 `canvas-snapshot-controller.ts`。
- 未修改画布行为。
- 未修改 operation / executor。
- 未修改 history / undo / redo。
- 未修改 selection / drag 逻辑。
- 不触碰 Agent / provider / API。

当前基线：

- `src/components/workflow/WorkflowCanvas.tsx` 当前约 9124 行。
- `src/components/workflow/canvas-shell/CanvasStage.tsx` 当前约 206 行。
- `src/components/workflow/canvas-core/canvas-snapshot-controller.ts` 当前约 73 行。
- 已有 `crop/`、`expand/`、`redraw/`、`generation/` executor / operation 初步拆分。
- `WorkflowCanvas.tsx` 仍承担 shell、UI、状态协调、资源、历史、保存、交互和图片操作调度等大量职责。

## Current Phase Whitelist

Phase 3 允许修改：

- `docs/workflow-canvas-refactor-status.md`
- `src/components/workflow/WorkflowCanvas.tsx`
- `src/components/workflow/canvas-shell/*`
- `src/components/workflow/canvas-state/*`
- `src/components/workflow/canvas-core/*`

Phase 3 禁止修改：

- `src/lib/**`
- `src/app/api/**`
- operation / executor 文件
- Agent 文件
- API route
- history 实现
- selection / drag 逻辑
- persistence 语义

## Current Phase Acceptance

Phase 3 完成标准：

- snapshot 创建入口有独立 controller。
- snapshot 应用前清理 groups / asset refs 的规则有独立 controller。
- history commit 入口仍然单一清晰。
- 不改变 undo / redo、selection、history commit 行为。
- Phase 3 验证通过。

## Next Phase

下一 Phase：Phase 4 - Extract Assets And History Panels

目标：

- 把 asset modal / history modal 的列表状态、缓存、分页和批量操作从 shell 中拿出去。
- 保持使用资产、删除资产、历史项使用、批量操作行为等价。
- 不触碰 Agent / provider / API。

Phase 4 白名单：

- `docs/workflow-canvas-refactor-status.md`
- `src/components/workflow/WorkflowCanvas.tsx`
- `src/components/workflow/canvas-shell/*`
- `src/components/workflow/canvas-panels/*`

Phase 4 验证：

```bash
git diff --check
npx.cmd tsc --noEmit
npm.cmd run lint
node scripts/verify-canvas-assets.mjs
node scripts/verify-canvas-project-persistence.mjs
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

### Phase 3 - Extract Canvas State And History Boundary

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-core/canvas-snapshot-controller.ts`。
- 将 snapshot 创建入口收拢到 `createCanvasSnapshotFromState`。
- 将 snapshot 应用前的 clone、groups 清理、asset refs 清理收拢到 `prepareCanvasSnapshotForApply`。
- 将 history commit action 收拢到 `commitCanvasSnapshotHistory`。
- 将删除节点后的 groups / asset refs 清理调用改为走 controller 入口。
- `WorkflowCanvas.tsx` 从约 9128 行降到约 9124 行。
- `canvas-snapshot-controller.ts` 当前约 73 行。
- 未修改 operation / executor。
- 未修改 history / undo / redo 语义。
- 未修改 selection / drag 行为。
- 未触碰 Agent / provider / API。

验证结果：

- `git diff --check` 通过。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts/verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts/verify-workflow-canvas-executor-boundaries.mjs` 通过。
- `http://127.0.0.1:3020/studio/workflow` HTTP 200，包含 Next app marker。

额外复核：

- `node scripts/verify-canvas-groups.mjs` 未通过；原因是该脚本仍只扫描 `WorkflowCanvas.tsx` 中的 group frame 字符串，而 Phase 2 已将相关 JSX 移入 `CanvasStage.tsx` / `CanvasToolbarComponents.tsx`。本 Phase 未修改 `scripts/`，因为它不在 Phase 3 白名单。

下一步：

- 等 Min 确认后进入 Phase 4 - Extract Assets And History Panels。
