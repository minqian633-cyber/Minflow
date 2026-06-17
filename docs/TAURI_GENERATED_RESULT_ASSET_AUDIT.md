# Tauri Generated Result Asset Audit

本文档是 Phase 2O-A 的只读审计结论。目标是确认 Tauri 桌面版在接入生图、扩图、重绘、裁剪、Codex 图片结果前，哪些存储链路已经可复用，哪些位置需要分阶段补齐。

## 结论

2M / 2N 的方向可行，但 Phase 2O 不建议直接大范围接入所有生成结果。下一步应先补项目保存/加载的 `mediaRef` contract，再接远程生成结果和本地裁剪结果。

原因：

- 上传、拖入、粘贴图片已经能在 Tauri 下通过 `mediaRef` 写入 AppData。
- 资产库和历史面板已经能在 Tauri 下绕开 Next API，写入 AppData。
- 生成、扩图、重绘结果仍默认通过 IndexedDB 的 `workflow-storage.ts` 存储。
- 裁剪结果仍默认通过 IndexedDB 存储本地 Blob。
- 项目保存和 hydration 目前主要识别 `blob:`、`data:` 和 IndexedDB artifact id，还没有完整识别 `metadata.storage === "asset-media"` 与 `mediaRef`。

因此，如果先把更多图片结果接入 Tauri 本地文件，但项目 JSON 仍长期保存 WebView 显示 URL，就会留下跨机器/重启恢复风险。

## 已具备能力

### 上传 / 粘贴 / 拖入图片

入口文件：

- `src/components/workflow/canvas-interactions/canvas-image-input-helpers.ts`
- `src/components/workflow/desktop-asset-storage.ts`
- `src-tauri/src/assets.rs`

当前状态：

- Tauri runtime 下，`uploadWorkflowStableImageSource` 已经调用 `storeDesktopWorkflowImageSource`。
- 返回字段包含 `imageUrl`、`mediaRef`、`thumbnailUrl`、`previewUrl`、`mimeType`、`sizeBytes`。
- `buildWorkflowImageArtifact` 已经在 artifact metadata 中写入 `storage: "asset-media"` 和 `mediaRef`。
- Web / Next runtime 仍继续走 `/api/workflow/stable-image-source`。

### 资产 / 历史面板

入口文件：

- `src/components/workflow/asset-history-service.ts`
- `src/components/workflow/desktop-asset-history-service.ts`
- `src-tauri/src/assets.rs`

当前状态：

- Tauri runtime 下优先走 desktop history service。
- `data:` / `blob:` 输入会被写入 AppData，并在记录中保存 `mediaRef`。
- Web / Next / Electron 旧路径保持不变。

## 主要缺口

### 1. 远程生成结果仍默认落 IndexedDB

相关文件：

- `src/components/workflow/image-result-asset.ts`
- `src/components/workflow/generation/image-generation-command-executor.ts`
- `src/components/workflow/expand/outpaint-command-executor.ts`
- `src/components/workflow/redraw/redraw-command-executor.ts`
- `src/components/workflow/canvas-operations/use-image-generation-runner.ts`
- `src/components/workflow/canvas-operations/use-image-outpaint-runner.ts`
- `src/components/workflow/canvas-operations/use-image-redraw-runner.ts`
- `src/components/workflow/canvas-operations/use-codex-api-image-generation-runner.ts`

审计结果：

- 三条远程链路已经共享 `prepareRemoteImageResultAsset` 这个接入点。
- 当前 `prepareRemoteImageResultAsset` 固定调用 `storeWorkflowImageUrl`，即 IndexedDB。
- executor 已经有 `resultAssetAdapter.prepareRemoteResultAsset` 扩展位，可以无须改 provider/API payload 就接入 Tauri 存储。
- history payload 仍多处使用原始远程 URL，例如 `result.sourceUrl` 或 `generatedImage.imageUrl`，没有携带 `mediaRef`。

### 2. 裁剪结果仍默认落 IndexedDB

相关文件：

- `src/components/workflow/crop/crop-command-executor.ts`
- `src/components/workflow/crop/crop-operation.ts`
- `src/components/workflow/canvas-operations/use-image-crop-runner.ts`

审计结果：

- 裁剪是本地 canvas 导出 Blob，不依赖 AI provider。
- 当前默认 `storeWorkflowImageBlob`，即 IndexedDB。
- `crop-operation.ts` 写入 artifact metadata `storage: "indexeddb"`。
- history payload 写入当前显示 URL，没有 `mediaRef`。

### 3. 项目保存 / 加载还不完整识别 mediaRef

相关文件：

- `src/components/workflow/workflow-data.ts`
- `src/components/workflow/project-storage.ts`
- `src/components/workflow/canvas-persistence/workflow-document-hydration.ts`
- `src/components/workflow/canvas-assets.ts`

审计结果：

- `workflow-data.ts` 当前只会清理 `blob:` / `data:`，并且只对 `storage: "indexeddb"` 的 artifact 做 URL 清理。
- `project-storage.ts` 的本地备份清理只识别 `data:` / `blob:`。
- `workflow-document-hydration.ts` 当前只会通过 IndexedDB artifact id 恢复 URL。
- `canvas-assets.ts` 的 stable URL 判断偏 Web 路径；Tauri 下更应该以 `mediaRef` 为长期稳定依据。

这是 Phase 2O 继续前必须先补的 contract，否则后续接入越多生成结果，项目 JSON 长期保存绝对显示 URL 的概率越高。

## 建议数据 contract

运行时显示可以继续使用 `imageUrl` / `displayUrl`。

长期保存应优先保存：

- artifact `metadata.storage: "asset-media"`
- artifact `metadata.mediaRef`
- artifact `metadata.thumbnailRef`
- artifact `metadata.previewRef`
- `mimeType`
- `sizeBytes`
- `width`
- `height`

历史记录应优先保存：

- `mediaRef`
- `thumbnailRef`
- `previewRef`
- `mimeType`
- `sizeBytes`
- `assetId`
- `nodeId`

项目保存时：

- 对 `metadata.storage === "asset-media"` 且存在 `mediaRef` 的图片 artifact，不应长期依赖 WebView 显示 URL。
- 对 params / references / artifacts 中可由 `mediaRef` 恢复的显示 URL，应允许清理或重建。
- undo / redo snapshot 也要使用同一套清理规则，避免历史栈把大图或本机显示 URL 带回项目 JSON。

项目加载时：

- IndexedDB artifact id 仍走现有 hydration。
- `asset-media` metadata 应通过 Tauri resolver 把 `mediaRef` 解析回 WebView 可读 URL。
- 非 Tauri runtime 不应调用 Tauri resolver，旧 Web 路径保持不变。

## Phase 2O-B：项目 mediaRef 保存 / 加载保护

目标：先确保项目 JSON 不长期依赖 Tauri 显示 URL，并能从 `mediaRef` 恢复显示。

白名单文件：

- `src/components/workflow/workflow-data.ts`
- `src/components/workflow/project-storage.ts`
- `src/components/workflow/canvas-persistence/workflow-document-hydration.ts`
- `src/components/workflow/desktop-asset-storage.ts`
- `scripts/verify-tauri-project-media-ref-hydration.mjs`
- `package.json`

实施边界：

- 不改 UI。
- 不改 provider / API / model mapping。
- 不改生图请求 payload。
- 不改 history / undo / redo 语义，只复用现有 document sanitize / hydration 入口。
- Web / Next / Electron 不调用 Tauri resolver。

验证：

```bash
node scripts\verify-tauri-project-media-ref-hydration.mjs
node scripts\verify-canvas-image-source-stability.mjs
node scripts\verify-canvas-project-persistence.mjs
npx.cmd tsc --noEmit
npm.cmd run lint
git diff --check
```

## Phase 2O-C：远程生成结果资产化

目标：让生图、扩图、重绘、Codex API 出图在 Tauri 下写入 AppData，并把 `mediaRef` 写入 artifact/history。

白名单文件：

- `src/components/workflow/image-result-asset.ts`
- `src/components/workflow/generation/image-generation-operation.ts`
- `src/components/workflow/expand/outpaint-operation.ts`
- `src/components/workflow/redraw/redraw-operation.ts`
- `src/components/workflow/canvas-operations/codex-api-image-payload-helpers.ts`
- `scripts/verify-tauri-generated-result-assets.mjs`
- `package.json`

实施边界：

- 只改结果资产化，不改请求参数、模型选择、provider fallback。
- Tauri 下优先 `storeDesktopAssetMedia`。
- Web 下继续 IndexedDB 路径。
- history payload 写入 `mediaRef` / `thumbnailRef` / `previewRef`。

## Phase 2O-D：裁剪结果资产化

目标：让本地裁剪 Blob 在 Tauri 下写入 AppData。

白名单文件：

- `src/components/workflow/crop/crop-command-executor.ts`
- `src/components/workflow/crop/crop-operation.ts`
- `src/components/workflow/canvas-operations/use-image-crop-runner.ts`
- `scripts/verify-tauri-crop-result-assets.mjs`
- `package.json`

实施边界：

- 不改裁剪 overlay。
- 不改裁剪几何算法。
- 不改裁剪节点、连线、selection、notice 语义。
- Web 下继续 IndexedDB 路径。

验证需额外覆盖：

```bash
npm.cmd run verify:canvas-history
node scripts\verify-workflow-canvas-executor-boundaries.mjs
```

## Phase 2O-E：Codex sidecar 图片历史去 data URL

目标：Codex sidecar 生成图已经通过 `stableImage` 得到 `mediaRef` 时，history 不再重复写入 data URL。

白名单文件：

- `src/components/workflow/canvas-operations/use-codex-generated-image-insert-actions.ts`
- `src/components/workflow/canvas-operations/codex-generated-image-payload-helpers.ts`
- `scripts/verify-tauri-codex-generated-image-history.mjs`
- `package.json`

实施边界：

- 不改 Codex sidecar fetch。
- 不改 Agent 行为。
- 只清理 history payload 的媒体引用。

## 暂不做

- 不删除 Electron 路线。
- 不把 Tauri 存储接进 API settings。
- 不改 provider / model mapping。
- 不改 AI 请求 payload。
- 不改画布 UI。
- 不改 `.minflow-data`。
- 不提交生成图片或用户素材。
