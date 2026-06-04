# Canvas Core Autorun Runbook

## 1. Current Objective

当前目标是：

- 瘦身 WorkflowCanvas.tsx。
- 结构化 Canvas Core。
- 模块化 Canvas operation execution pipeline。
- Crop 是第一个 command/executor 试点。
- 当前不是 Agent 优化。
- 当前不是 provider/API 改造。
- 当前不是 UI 重做。

## 2. Ideal Architecture

### WorkflowCanvas.tsx

最终职责：

- Canvas shell。
- React Flow wiring。
- nodes / edges 状态入口。
- UI / overlay lifecycle。
- commit scheduling。
- project save/load entry。

不应该长期负责：

- Crop 怎么导出 Blob。
- 图片怎么写 IndexedDB。
- object URL 怎么生成。
- result node / edge 怎么拼。
- history payload 怎么拼。
- 每个操作的失败 patch 怎么做。
- 每个操作的 API payload 怎么组。
- 每个操作的副作用执行细节。

### Canvas Core Helpers

负责：

- selection。
- edit mode。
- snapshot。
- history request。
- notice helper。

### Canvas Commands

负责：

- 用统一 command 描述一次画布操作意图。
- 不包含 Blob、object URL、raw image URL、full node data、history payload。

### Canvas Operation Executors

负责：

- 执行 Crop / Outpaint / Redraw / Image Generation commands。
- 通过 adapters 执行副作用。
- 不直接调用 React state、showNotice、historyService、overlay onComplete。

### Operation Builders

负责：

- 纯构造 result node。
- 纯构造 edge。
- 纯构造 after snapshot。
- 纯构造 history payload。
- 纯构造 notice message。
- 不直接 setState。
- 不直接 showNotice。
- 不直接写 history。
- 不直接调用 provider/API。

### Asset / Export / Storage Layer

负责：

- Blob。
- IndexedDB。
- object URL。
- runtime display。
- asset metadata。

### History / Notice / Commit Layer

负责：

- applyCanvasStateChange。
- historyService。
- showNotice。
- selection commit。
- undo/redo semantics。
- overlay success/failure lifecycle。

## 3. Completed Milestones

### Phase 1 completed: Image Operation Modules

已完成：

- crop-operation.ts
- outpaint-operation.ts
- redraw-operation.ts
- image-generation-operation.ts
- image-result-asset.ts

作用：

- 把 Crop / Outpaint / Redraw / Image Generation 的 result node、edge、after snapshot、history payload、notice 等构造逻辑从 WorkflowCanvas.tsx 中抽出。

### Phase 2 completed: Canvas Core Helpers

已完成：

- image-edit-mode.ts
- canvas-selection.ts
- canvas-snapshot.ts
- canvas-history-requests.ts
- canvas-operation-notices.ts

作用：

- 把 active edit mode、selection、snapshot、history request、notice diagnostic 等低风险纯逻辑抽出。

### Phase 3 completed: Crop Command / Contract Chain

已完成：

- 8ed4637 crop command dry-run diagnostics
- c2c936b verify crop command dry-run boundaries
- b3dff64 crop command replay dry run
- bf15820 crop source image resolver dry run
- 5ebfdf2 crop export storage contract dry run
- 8d76301 crop handoff contract dry run

作用：

- 建立 Crop command / replay / source resolver / export-storage / handoff contract 链条。
- 为真正 executor 迁移做边界准备。

### Phase 4 started: Crop Executor

已完成：

- c755b0c crop command executor pilot
- 7e7126d real bounded Crop executor migration

## 4. Current Phase Position

当前已完成 Phase 4-2。

下一步应根据实际 git history 判断：

- 如果 Phase 4-2 尚未提交，下一步是 Phase 4-2：真实 Crop Executor 最小迁移。
- 如果 Phase 4-2 已提交，下一步是 Phase 4-3：Crop executor equivalence verification / cleanup planning。
- 不要自动跳阶段。
- 不要自动进入下一 Phase，除非用户明确要求。

## 5. Phase 4-2 Definition

Phase 4-2 目标：

把 runImageCrop 中 export/storage/object URL/builder 真实执行主链路迁入 crop-command-executor.ts。

允许迁入 executor：

- exportImageCropToBlob。
- storeWorkflowImageBlob。
- createWorkflowAssetObjectUrl。
- trackAssetObjectUrl。
- buildImageCropOperation。
- 返回 operation / afterSnapshot / historyItemPayload / noticeMessage。
- 返回安全 diagnostic。

必须留在 WorkflowCanvas：

- before snapshot 获取。
- source validation/stabilization，除非有等价迁移证明。
- crop rect clamp，除非有等价迁移证明。
- overlay submit / onComplete。
- applyCanvasStateChange。
- showNotice。
- historyService.createHistoryItem。
- media history cache refresh / modal active refresh。
- activeCropNodeId 成功关闭、失败保留。
- catch/rethrow 范围和用户可见错误提示。

Phase 4-2 禁止：

- 不要接 Agent。
- 不要碰 provider/API。
- 不要碰 Outpaint / Redraw / Image Generation。
- 不要改 Crop overlay UI。
- 不要改 undo/redo 语义。
- 不要改 selection/notice/overlay 行为。
- 不要自动进入 Phase 4-3，除非用户明确要求。

## 6. Future Phase Plan

### Phase 4-2

Real bounded Crop executor migration。

目标：

- 迁移 Crop 真实执行主链路。
- 保留 WorkflowCanvas commit/UI/overlay/history/notice 层。
- 完成自动验证和浏览器自动化验证。

### Phase 4-3

Crop executor equivalence verification。

目标：

- 验证 Crop executor 接管后的等价性。
- 重点检查 undo/redo、history、persistence、selection、overlay success/failure。
- 如有必要，补充验证脚本。
- 不急着继续大拆。

### Phase 4-4

Reduce WorkflowCanvas crop-specific code after equivalence is proven。

目标：

- 在 Phase 4-2/4-3 稳定后，再减少 WorkflowCanvas 中 Crop 专属代码。
- 只做小范围清理。
- 不改变用户可见行为。

### Phase 5

Evaluate command/executor expansion。

目标：

- 评估 Outpaint / Redraw / Image Generation 是否可以采用 command/executor contract。
- 不要一次性迁移所有操作。
- 每个功能必须单独审计、单独迁移、单独验证。

### Phase 6

WorkflowCanvas shell split。

目标：

- 在 operation executor 边界稳定后，再考虑更大的 WorkflowCanvas shell 拆分。
- 不要提前做大拆。

## 7. Autorun Modes

### Audit Mode

规则：

- 只读审计。
- 不修改文件。
- 不提交。
- 输出风险判断和下一步建议。

### Single Phase Mode

规则：

- 只执行用户指定 Phase。
- 完成后停止。
- 等用户确认。
- 不自动进入下一阶段。

### Batch Phase Mode

规则：

- 只在用户明确指定多个 Phase 时使用。
- 每个 Phase 单独 commit。
- 任一验证失败立即停止。
- 任一 diff 超范围立即停止。
- 任一需要人工产品判断立即停止。
- 不自动 merge。

## 8. Commit Rules

- 每个 Phase 一个 commit。
- commit message 使用清晰前缀，例如：
  - refactor:
  - test:
  - fix:
  - docs:
- 不要混入无关文件。
- 提交前必须确认 git status --short 只包含本 Phase 文件。
- 提交后必须确认工作区干净。
- 不要自动 merge。
- 不要把多个 Phase 混成一个 commit。

## 9. Required Validation Groups

### Core Crop / Executor

常用命令：

- node scripts/verify-crop-command-executor.mjs
- node scripts/verify-crop-command-dry-run.mjs
- node scripts/verify-crop-command-replay.mjs
- node scripts/verify-crop-source-image-resolver.mjs
- node scripts/verify-crop-export-storage-contract.mjs
- node scripts/verify-crop-handoff-contract.mjs
- node scripts/verify-canvas-crop.mjs

### Regression

常用命令：

- npm.cmd run verify:canvas-history
- node scripts/verify-canvas-outpaint.mjs
- node scripts/verify-image-redraw.mjs
- node scripts/verify-image-redraw-composite.mjs
- node scripts/verify-image-generation-stability.mjs
- node scripts/verify-canvas-agent-chat-persistence.mjs

### Quality

常用命令：

- npx.cmd tsc --noEmit
- npm.cmd run lint
- npm.cmd run build
- git diff --check

### Validation Selection Rules

- docs-only change 不需要跑完整 build，但至少要跑 git diff --check。
- production execution path change 必须跑完整验证。
- UI behavior change 必须优先尝试浏览器自动化。
- Crop execution path change 必须至少验证：
  - Crop creates a new node.
  - Original node remains.
  - Result node is visible.
  - undo/redo works.
  - history does not break.
  - overlay success/failure semantics remain equivalent.

## 10. Browser / UI Verification Rules

图相关 UI 验证必须使用：

- 可见、可读、真实渲染的图片节点。
- 不要使用空白节点。
- 不要使用失败历史节点。
- 不要只依赖旧 canvas history 里的不可读图。
- 如果没有可用图，应创建或粘贴新的测试图片节点。

优先级：

1. 脚本验证。
2. 静态等价复核。
3. 浏览器自动化。
4. 只有自动化不可用或需要产品判断时，才请求人工 UI。

## 11. Safety Boundaries

默认不要输出或记录：

- raw URL。
- data URL。
- base64。
- Blob。
- objectUrl。
- displayUrl。
- asset object。
- full command。
- full node data。
- full history payload。
- API key。
- provider payload。

diagnostic 必须只包含安全摘要。

## 12. Report Format

每次 Codex 完成后必须按这个格式回复：

1. 开始 git status --short
2. 当前 HEAD
3. 执行模式：Audit / Single Phase / Batch Phase
4. 本次 Phase
5. 修改文件列表
6. 具体做了什么
7. 明确没有做什么
8. 验证结果
9. 浏览器自动化 / UI 验证结果，如果适用
10. commit hash，如果已提交
11. 结束 git status --short
12. 是否需要用户确认下一步
