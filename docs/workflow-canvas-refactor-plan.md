# WorkflowCanvas Refactor Plan

本文件是当前 `WorkflowCanvas.tsx` 瘦身工作的主施工图。

核心目标：

> WorkflowCanvas 只做画布壳子，功能各回各家。

本计划用于约束后续每个会话、每个 Phase 的修改方向。开始任何本工作流代码修改前，必须先读取：

1. `AGENTS.md`
2. `docs/workflow-canvas-refactor-plan.md`
3. `docs/workflow-canvas-refactor-status.md`

如果本文件与 `AGENTS.md` 冲突，以 `AGENTS.md` 为准。

## Scope

当前工作是 Canvas Core / WorkflowCanvas shell 瘦身，不是 Agent 优化。

本轮目标不是重写画布，也不是重做 UI，而是逐步把 `WorkflowCanvas.tsx` 中混在一起的职责拆到清晰模块里，并保持现有行为等价。

最终 `WorkflowCanvas.tsx` 应只负责：

- 挂载 `ReactFlowProvider`
- 组合画布 shell / hooks / providers
- 传递少量顶层 props
- 保留必要入口，不承载具体功能实现

最终它不应继续直接负责：

- 内嵌 UI 子组件
- 资源库面板状态
- 历史库面板状态
- 项目保存 / 恢复 / hydration 细节
- 选区 / 框选 / 节点拖拽 / 连线 / 分组拖拽的具体逻辑
- Crop / Outpaint / Redraw / Image Generation 的外层执行调度
- 大量 canvas helper / DOM helper / image helper

## Non-goals

本轮默认禁止：

- 不接 Agent。
- 不碰 provider / API route / model mapping。
- 不改 UI 行为。
- 不改 history / undo / redo 语义。
- 不改 selection / notice / overlay 行为。
- 不一次性大拆 `WorkflowCanvas.tsx`。
- 不移动现有路由。
- 不改变公共数据结构。
- 不新增依赖。
- 不为了行数下降而牺牲可读性或行为等价。

Agent 只是未来可能的消费者，不是当前重构主线。

## Existing Context

上一轮已经完成部分 operation / executor 边界抽离。当前已有目录包括：

- `src/components/workflow/crop/`
- `src/components/workflow/expand/`
- `src/components/workflow/redraw/`
- `src/components/workflow/generation/`

这些模块不代表 `WorkflowCanvas.tsx` 已经拆完。当前剩余问题是：`WorkflowCanvas.tsx` 仍然承担大量 shell、UI、状态协调、历史、资源、保存、交互和操作调度职责。

因此本轮重点是继续把 `WorkflowCanvas.tsx` 变薄，而不是重拆已有 executor。

## Target Shape

长期目录目标如下。实际落地必须按 Phase 小步创建，不得一次性铺目录。

```text
src/components/workflow/
  WorkflowCanvas.tsx

  canvas-shell/
    WorkflowCanvasShell.tsx
    CanvasStage.tsx
    CanvasTopBar.tsx
    CanvasControls.tsx
    CanvasOverlays.tsx
    CanvasContextMenus.tsx

  canvas-core/
    canvas-snapshot-controller.ts
    canvas-node-layout.ts
    canvas-copy-paste.ts
    canvas-viewport.ts

  canvas-state/
    use-canvas-state.ts
    use-canvas-history.ts
    use-canvas-selection.ts
    use-canvas-groups.ts

  canvas-persistence/
    use-canvas-persistence.ts
    workflow-document-hydration.ts

  canvas-panels/
    use-assets-panel.ts
    use-history-panel.ts
    AddCanvasAssetsDialog.tsx

  canvas-interactions/
    use-node-dragging.ts
    use-edge-connections.ts
    use-canvas-shortcuts.ts
    use-selection-drag.ts

  canvas-operations/
    use-image-operations.ts
    use-codex-image-operations.ts

  crop/
  expand/
  redraw/
  generation/
```

## Global Phase Rules

每次只做一个 Phase，除非 Min 明确要求 Batch Phase。

每个 Phase 必须：

- 开始前检查 `git status --short`。
- 开始前确认当前 Phase 白名单。
- 只修改当前 Phase 白名单文件。
- 不顺手重构无关模块。
- 验证通过后汇报。
- 单独 commit，前提是 Min 已明确授权该 Phase 提交。

如果没有提交授权，则应在实施前先向 Min 确认，因为本工作流要求每个 Phase 单独 commit。

## Stop Conditions

遇到以下情况必须停止并汇报，不要继续硬拆：

- 开始时 `git status --short` 不干净。
- 需要修改当前 Phase 白名单外文件。
- 需要碰 Agent / provider / API。
- 需要改变 UI / history / undo / redo / selection / notice / overlay 行为。
- 验证失败且原因不明确。
- 浏览器自动化无法确认真实行为，但当前 Phase 依赖真实行为确认。
- 需要用户产品判断。
- diff 明显超出当前 Phase 范围。
- 想进入下一 Phase，但 Min 没有授权。

## Phase 0 - Baseline And Guardrails

目标：锁定基线，确认当前画布健康状态。

允许修改：

- `docs/workflow-canvas-refactor-plan.md`
- `docs/workflow-canvas-refactor-status.md`

禁止修改：

- `src/components/workflow/WorkflowCanvas.tsx`
- 任何运行时代码

操作：

- 记录当前 `WorkflowCanvas.tsx` 行数。
- 记录当前 Phase 状态。
- 确认已有验证脚本。
- 运行 docs-only 验证。

验证：

```bash
git diff --check
git status --short
```

完成标准：

- 两个计划文档存在。
- 未修改运行时代码。
- `git diff --check` 通过。

## Phase 1 - Extract Presentational UI

目标：先拆低风险内嵌 UI 子组件，不碰画布行为。

候选拆出：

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

允许修改：

- `src/components/workflow/WorkflowCanvas.tsx`
- `src/components/workflow/canvas-shell/*`
- `src/components/workflow/canvas-panels/AddCanvasAssetsDialog.tsx`

禁止修改：

- operation / executor 文件
- Agent 文件
- API route
- history 实现
- selection / drag 逻辑

验证：

```bash
git diff --check
npx.cmd tsc --noEmit
npm.cmd run lint
node scripts/verify-workflow-canvas-closeout-audit.mjs
node scripts/verify-workflow-canvas-executor-boundaries.mjs
```

完成标准：

- UI 子组件从 `WorkflowCanvas.tsx` 移出。
- 组件 props 保持显式。
- 没有行为逻辑迁移。
- 验证通过。

## Phase 2 - Extract Canvas Shell

目标：把主 JSX 和 React Flow stage 从 `WorkflowCanvas.tsx` 中拆出。

候选新增：

- `src/components/workflow/canvas-shell/WorkflowCanvasShell.tsx`
- `src/components/workflow/canvas-shell/CanvasStage.tsx`
- `src/components/workflow/canvas-shell/CanvasOverlays.tsx`
- `src/components/workflow/canvas-shell/CanvasContextMenus.tsx`

允许修改：

- `src/components/workflow/WorkflowCanvas.tsx`
- `src/components/workflow/canvas-shell/*`

禁止修改：

- state 语义
- operation 调度
- history 提交逻辑
- persistence 逻辑

验证：

```bash
git diff --check
npx.cmd tsc --noEmit
npm.cmd run lint
node scripts/verify-workflow-canvas-closeout-audit.mjs
node scripts/verify-workflow-canvas-executor-boundaries.mjs
```

完成标准：

- `WorkflowCanvas.tsx` 主要保留 provider 和 shell 入口。
- React Flow stage 有独立组件。
- 无用户可见行为变化。

## Phase 3 - Extract Canvas State And History Boundary

目标：把 nodes / edges / groups / asset refs / snapshot / history commit 收拢到稳定 hook 或 controller。

候选新增：

- `src/components/workflow/canvas-state/use-canvas-state.ts`
- `src/components/workflow/canvas-state/use-canvas-history.ts`
- `src/components/workflow/canvas-core/canvas-snapshot-controller.ts`

允许修改：

- `src/components/workflow/WorkflowCanvas.tsx`
- `src/components/workflow/canvas-shell/*`
- `src/components/workflow/canvas-state/*`
- `src/components/workflow/canvas-core/*`

风险：

- undo / redo
- snapshot consistency
- selection persistence
- canvas groups / asset refs cleanup

验证：

```bash
git diff --check
npx.cmd tsc --noEmit
npm.cmd run lint
npm.cmd run verify:canvas-history
node scripts/verify-canvas-groups.mjs
node scripts/verify-workflow-canvas-closeout-audit.mjs
```

完成标准：

- history commit 入口仍然单一清晰。
- snapshot 创建和应用行为等价。
- 普通 pan / zoom 不进入撤销栈。

## Phase 4 - Extract Assets And History Panels

目标：把 asset modal / history modal 的列表状态、缓存、分页和批量操作从 shell 中拿出去。

候选新增：

- `src/components/workflow/canvas-panels/use-assets-panel.ts`
- `src/components/workflow/canvas-panels/use-history-panel.ts`

允许修改：

- `src/components/workflow/WorkflowCanvas.tsx`
- `src/components/workflow/canvas-shell/*`
- `src/components/workflow/canvas-panels/*`

禁止修改：

- `asset-history-service.ts` 默认行为
- API route
- asset / history 返回结构

验证：

```bash
git diff --check
npx.cmd tsc --noEmit
npm.cmd run lint
node scripts/verify-canvas-assets.mjs
node scripts/verify-canvas-project-persistence.mjs
```

完成标准：

- assets / history 面板状态不再堆在 `WorkflowCanvas.tsx`。
- 使用资产、删除资产、历史项使用、批量操作行为等价。

## Phase 5 - Extract Persistence And Hydration

目标：把项目读取、hydration、server/local fallback、auto-save 拆出。

候选新增：

- `src/components/workflow/canvas-persistence/use-canvas-persistence.ts`
- `src/components/workflow/canvas-persistence/workflow-document-hydration.ts`

允许修改：

- `src/components/workflow/WorkflowCanvas.tsx`
- `src/components/workflow/canvas-persistence/*`
- 必要时只读复核 `project-storage.ts` / `workflow-storage.ts`

禁止修改：

- project document schema
- API route
- `.minflow-data`
- `.env*`

验证：

```bash
git diff --check
npx.cmd tsc --noEmit
npm.cmd run lint
npm.cmd run build
node scripts/verify-canvas-project-persistence.mjs
node scripts/verify-canvas-image-source-stability.mjs
```

完成标准：

- 保存 / 加载 / 自动保存行为等价。
- stable image source hydration 不倒退。

## Phase 6 - Extract Canvas Interactions

目标：把选区、框选、节点拖拽、连线、分组拖拽、快捷键拆成独立 hooks。

候选新增：

- `src/components/workflow/canvas-interactions/use-selection-drag.ts`
- `src/components/workflow/canvas-interactions/use-node-dragging.ts`
- `src/components/workflow/canvas-interactions/use-edge-connections.ts`
- `src/components/workflow/canvas-interactions/use-canvas-shortcuts.ts`
- `src/components/workflow/canvas-state/use-canvas-groups.ts`

风险：

- selection 行为
- node drag history
- edge reference sync
- group movement
- undo / redo

验证：

```bash
git diff --check
npx.cmd tsc --noEmit
npm.cmd run lint
npm.cmd run verify:canvas-history
node scripts/verify-canvas-groups.mjs
node scripts/verify-node-snapping.mjs
node scripts/verify-workflow-canvas-closeout-audit.mjs
```

真实行为变更风险较高，完成后必须浏览器验证基础画布交互。

完成标准：

- 拖拽、框选、连线、分组移动行为等价。
- 节点拖动进入历史，普通视口 pan / zoom 不进入历史。

## Phase 7 - Extract Image Operation Runners

目标：把 `runImageRedraw` / `runImageCrop` / `runImageExpand` / `runImageGeneration` 外层调度从 shell 拆到 operation runner hook。

候选新增：

- `src/components/workflow/canvas-operations/use-image-operations.ts`
- `src/components/workflow/canvas-operations/use-codex-image-operations.ts`

保留现有 executor：

- `src/components/workflow/crop/`
- `src/components/workflow/expand/`
- `src/components/workflow/redraw/`
- `src/components/workflow/generation/`

禁止修改：

- provider / API route
- model mapping
- request payload semantics
- history item schema

验证：

```bash
git diff --check
npx.cmd tsc --noEmit
npm.cmd run lint
node scripts/verify-crop-command-executor.mjs
node scripts/verify-outpaint-command-executor.mjs
node scripts/verify-redraw-command-executor.mjs
node scripts/verify-image-generation-command-executor.mjs
node scripts/verify-workflow-canvas-executor-boundaries.mjs
node scripts/verify-workflow-canvas-closeout-audit.mjs
```

完成标准：

- shell 不再直接承载四类图片操作 runner。
- executor 边界保持。
- history / notice / selection / overlay 行为等价。

## Phase 8 - Closeout

目标：收尾检查最终结构，确认 `WorkflowCanvas.tsx` 达到 shell 目标。

检查项：

- `WorkflowCanvas.tsx` 是否明显变薄。
- 是否仍有大块 UI 子组件留在里面。
- 是否仍有大块 assets / history / persistence / operation runner 留在里面。
- 是否仍有 provider / API / Agent 无关改动。
- 是否所有验证通过。

完整验证：

```bash
git diff --check
npx.cmd tsc --noEmit
npm.cmd run lint
npm.cmd run build
npm.cmd run verify:canvas-history
node scripts/verify-workflow-canvas-closeout-audit.mjs
node scripts/verify-workflow-canvas-executor-boundaries.mjs
node scripts/verify-canvas-assets.mjs
node scripts/verify-canvas-groups.mjs
node scripts/verify-canvas-project-persistence.mjs
node scripts/verify-canvas-image-source-stability.mjs
```

最终交付报告必须包含：

- `WorkflowCanvas.tsx` 最终行数。
- 每个拆分目录的职责。
- 每个 Phase 的 commit。
- 验证命令结果。
- 仍需人工检查的地方。

