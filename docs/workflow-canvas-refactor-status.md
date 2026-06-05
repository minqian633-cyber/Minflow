# WorkflowCanvas Refactor Status

本文件记录当前 `WorkflowCanvas.tsx` 瘦身工作的进度。

核心方向：

> WorkflowCanvas 只做画布壳子，功能各回各家。

每次继续本工作流前，先读取：

1. `AGENTS.md`
2. `docs/workflow-canvas-refactor-plan.md`
3. `docs/workflow-canvas-refactor-status.md`

## Current State

当前 Phase：Phase 4 - Extract Assets And History Panels

当前状态：

- 已抽离低风险 UI 子组件。
- 已抽离 React Flow 画布舞台到 `CanvasStage.tsx`。
- 已抽离 snapshot / history commit 入口到 `canvas-snapshot-controller.ts`。
- 已抽离 assets 面板列表状态、缓存、分页刷新到 `use-assets-panel.ts`。
- 已抽离 history 面板列表状态、缓存、分页刷新、zoom 和批量选择状态到 `use-history-panel.ts`。
- `WorkflowCanvas.tsx` 仍保留使用资产、删除资产、历史项使用、保存到资产等画布业务动作入口，未在本阶段迁移执行语义。
- 未修改画布行为。
- 未修改 operation / executor。
- 未修改 history / undo / redo。
- 未修改 selection / drag 逻辑。
- 不触碰 Agent / provider / API。

当前基线：

- `src/components/workflow/WorkflowCanvas.tsx` 当前约 8866 行。
- `src/components/workflow/canvas-shell/CanvasStage.tsx` 当前约 206 行。
- `src/components/workflow/canvas-core/canvas-snapshot-controller.ts` 当前约 73 行。
- `src/components/workflow/canvas-panels/use-assets-panel.ts` 当前约 164 行。
- `src/components/workflow/canvas-panels/use-history-panel.ts` 当前约 237 行。
- 已有 `crop/`、`expand/`、`redraw/`、`generation/` executor / operation 初步拆分。
- `WorkflowCanvas.tsx` 仍承担 shell、保存、交互和图片操作调度等大量职责；assets / history 列表面板状态已不再堆在壳子内。

## Current Phase Whitelist

Phase 4 允许修改：

- `docs/workflow-canvas-refactor-status.md`
- `src/components/workflow/WorkflowCanvas.tsx`
- `src/components/workflow/canvas-shell/*`
- `src/components/workflow/canvas-panels/*`

Phase 4 禁止修改：

- `src/lib/**`
- `src/app/api/**`
- `asset-history-service.ts` 默认行为
- asset / history 返回结构
- Agent 文件
- API route
- operation / executor 文件
- history / undo / redo 语义
- selection / drag / overlay / notice 行为

## Current Phase Acceptance

Phase 4 完成标准：

- assets 面板列表状态、缓存、分页刷新在 `use-assets-panel.ts` 中维护。
- history 面板列表状态、缓存、分页刷新、zoom 和批量选择状态在 `use-history-panel.ts` 中维护。
- `WorkflowCanvas.tsx` 只消费 hooks 输出的 `assetState` / `historyState`，不再直接维护 assets / history 列表缓存。
- 使用资产、删除资产、历史项使用、保存到资产、批量删除 / 下载 / 保存行为等价。
- 不触碰 Agent / provider / API。
- Phase 4 验证通过。

## Next Phase

下一 Phase：Phase 5 - Extract Persistence And Hydration

目标：

- 把项目读取、hydration、server/local fallback、auto-save 从 shell 中拆出去。
- 保持保存 / 加载 / 自动保存行为等价。
- 不触碰 Agent / provider / API。

Phase 5 白名单：

- `docs/workflow-canvas-refactor-status.md`
- `src/components/workflow/WorkflowCanvas.tsx`
- `src/components/workflow/canvas-persistence/*`
- 必要时只读复核 `project-storage.ts` / `workflow-storage.ts`

Phase 5 验证：

```bash
git diff --check
npx.cmd tsc --noEmit
npm.cmd run lint
npm.cmd run build
node scripts/verify-canvas-project-persistence.mjs
node scripts/verify-canvas-image-source-stability.mjs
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

- `node scripts/verify-canvas-groups.mjs` 已在后续验证脚本维护中更新扫描范围，现在同时检查 `WorkflowCanvas.tsx`、`CanvasStage.tsx` 和 `CanvasToolbarComponents.tsx`，当前通过。

下一步：

- 已进入 Phase 4 - Extract Assets And History Panels。

### Phase 4 - Extract Assets And History Panels

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-panels/asset-history-panel-constants.ts`。
- 新增 `src/components/workflow/canvas-panels/use-assets-panel.ts`，承载资产面板 items / category / query / loading / error / hasMore / list cache / refresh。
- 新增 `src/components/workflow/canvas-panels/use-history-panel.ts`，承载历史面板 items / counts / media type / zoom / sort / batch mode / selected ids / loading / error / hasMore / list cache / refresh。
- `WorkflowCanvas.tsx` 改为消费 `assetState` / `historyState`，并通过 `clearAssetListCache` / `clearHistoryListCache` 触发缓存失效。
- 使用资产、删除资产、上传资产、历史项使用、保存到资产、批量删除 / 下载 / 保存等业务动作仍保留在 `WorkflowCanvas.tsx`，本阶段不迁移执行语义。
- `WorkflowCanvas.tsx` 从约 9124 行降到约 8866 行。
- 未修改 `asset-history-service.ts` 默认行为。
- 未修改 API route、asset / history 返回结构。
- 未修改 operation / executor。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API。

验证结果：

- `git diff --check` 通过。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `node scripts/verify-canvas-assets.mjs` 通过。
- `node scripts/verify-canvas-project-persistence.mjs` 通过。

额外复核：

- `http://127.0.0.1:3020/studio/workflow` HTTP 200，包含 Next app marker。
- 内置浏览器打开已有项目后 `.react-flow` 存在。
- 内置浏览器打开资产弹窗，`workflow-assets-modal` 可见。
- 内置浏览器打开历史弹窗，`workflow-history-modal` 可见。

下一步：

- 等 Min 确认后进入 Phase 5 - Extract Persistence And Hydration。
