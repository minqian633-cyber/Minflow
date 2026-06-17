# Tauri Asset Storage Migration Plan

本文档记录 Tauri 桌面版的本地图片/素材存储迁移方案。当前阶段是只读审计和实施计划，不改运行时代码。

## 现状结论

Tauri 桌面壳已经可以打开真实 `WorkflowCanvas`，项目 JSON 也已经通过 Rust commands 保存到本地。但图片资产还没有完整桌面存储链路。

当前图片链路有三类来源：

- 上传/拖入/粘贴图片：`src/components/workflow/canvas-interactions/canvas-image-input-helpers.ts`
- 资产与历史面板：`src/components/workflow/asset-history-service.ts`
- 生图、改图、裁剪、扩图、Codex 图片结果：`src/components/workflow/canvas-operations/` 和各 operation executor

关键阻塞点：

- `uploadWorkflowStableImageSource` 现在调用 `/api/workflow/stable-image-source`。
- 资产上传现在调用 `/api/assets/upload`。
- asset/history media 文件现在由 Next API routes 暴露，例如 `/api/asset-media/...`、`/api/history-media/...`。
- Tauri 静态壳没有 Next server，因此这些 fetch 在桌面静态运行时不能作为长期依赖。
- `asset-history-service.ts` 有 localStorage fallback，但它会把图片变成 data URL；这只能兜底，不能作为桌面长期资产存储。

## 设计目标

- 保留现有 Web / Next / Electron 行为。
- 不改变 `WorkflowDocument` 的节点和 artifact schema。
- Tauri 下新增桌面资产适配层；Web 下继续走现有 API routes。
- 图片文件写到 Tauri app data 目录，不写入 repo，不写入 `.minflow-data`。
- 项目 JSON 里保存 `mediaRef` / `thumbnailRef` 等相对引用，不长期保存绝对路径。
- UI 显示时由桌面适配层把 `mediaRef` 解析为 WebView 可访问 URL。

## 建议存储形态

Tauri app data root 仍由 `src-tauri/src/storage.rs` 统一管理。

建议新增目录：

```text
assets/originals/<sha256>.<ext>
assets/thumbnails/<sha256>.webp
history/originals/<sha256>.<ext>
history/thumbnails/<sha256>.webp
```

第一阶段可以先只实现 originals，不强行接 thumbnail 生成。没有缩略图时，`thumbnailUrl` 可以退回 `imageUrl`，保持画布可用优先。

## Phase 2M：Stable Image Source 桥

目标：让上传、拖入、粘贴图片在 Tauri 下能落到本地文件，并返回和现有 API 一致的字段。

状态：已实现。Tauri 下 `uploadWorkflowStableImageSource` 会改走 `desktop-asset-storage.ts`，通过 `store_desktop_image_source` 写入本地 AppData，并用 `convertFileSrc` 生成 WebView 可读 URL。非 Tauri runtime 仍继续走 `/api/workflow/stable-image-source`。

白名单文件建议：

- `src-tauri/src/assets.rs`
- `src-tauri/src/main.rs`
- `src/components/workflow/desktop-asset-storage.ts`
- `src/components/workflow/canvas-interactions/canvas-image-input-helpers.ts`
- `scripts/verify-tauri-asset-storage-adapter.mjs`
- `package.json`

实现边界：

- 新增 Rust command，例如 `store_desktop_image_source`。
- 前端在 `uploadWorkflowStableImageSource` 内判断 Tauri runtime。
- Tauri runtime 走 `desktop-asset-storage.ts` 动态 `invoke`。
- 非 Tauri runtime 继续 fetch `/api/workflow/stable-image-source`。
- 返回字段保持：`imageUrl`、`mediaRef`、`thumbnailUrl`、`thumbnailRef`、`previewUrl`、`width`、`height`、`mimeType`、`sizeBytes`。
- 先不接生图，不接资产面板，不接 API settings，不接 provider。

风险点：

- WebView2 对本地文件路径的访问策略。
- `imageUrl` 是否应存可显示 URL，还是只存 `mediaRef` 并在 hydrate 时解析。
- 图片尺寸读取如果 Rust 侧不引入图像库，第一阶段可以让前端继续用 `readImageDimensions(imageUrl)` 读取。

验证：

```bash
npm.cmd run verify:tauri-project-storage
npm.cmd run verify:tauri-workflow-route
node scripts\verify-tauri-asset-storage-adapter.mjs
npx.cmd tsc --noEmit
npm.cmd run lint
git diff --check
```

需要浏览器/Tauri 手动验证：

- 拖入一张图片。
- 关闭应用。
- 重新打开同一个项目。
- 图片节点仍可显示。

## Phase 2N：资产/历史面板桌面适配

目标：让资产库和历史记录在 Tauri 下使用文件存储，而不是 localStorage data URL fallback。

状态：已实现。Tauri 下 `asset-history-service.ts` 会优先分流到 `desktop-asset-history-service.ts`，通过 Rust commands 读写 AppData 下的资产/历史 JSON，并通过 `store_desktop_asset_media` 写入本地媒体文件。Web / Next / Electron 仍继续走原有 `/api/assets`、`/api/canvases/:id/history` 路径和既有 fallback。

白名单文件建议：

- `src-tauri/src/assets.rs`
- `src/components/workflow/desktop-asset-history-service.ts`
- `src/components/workflow/asset-history-service.ts`
- `scripts/verify-tauri-asset-history-adapter.mjs`

实现边界：

- Web 继续走 `/api/assets`、`/api/canvases/:id/history`。
- Tauri 下改走 Rust commands。
- 不改变 `Asset` / `HistoryItem` 类型字段。
- 不改资产面板 UI。

风险点：

- 现有 localStorage fallback 中的 data URL 不能直接迁移成长期方案。
- 历史记录和资产记录都引用同一批媒体文件时，要避免删除一个记录导致另一个记录失效。

## Phase 2O：生成结果资产化

目标：生图、改图、裁剪、扩图、Codex 图片结果在 Tauri 下也能写入本地 asset/history 文件。

状态：2O-A 只读审计已完成。结论是不要直接大范围接入所有生成结果；先补项目 `mediaRef` 保存/加载 contract，再分批接远程生成结果、本地裁剪结果和 Codex sidecar 历史记录。详见 `docs/TAURI_GENERATED_RESULT_ASSET_AUDIT.md`。

拆分后的建议顺序：

- Phase 2O-B：项目 `mediaRef` 保存 / 加载保护。
- Phase 2O-C：远程生成结果资产化，包括生图、扩图、重绘、Codex API 出图。
- Phase 2O-D：裁剪结果资产化。
- Phase 2O-E：Codex sidecar 图片历史去 data URL。

这个 Phase 不应和 2M / 2N 混在一次提交里。每个子 Phase 都必须单独确认白名单、单独验证、单独提交。

Phase 2O-B 建议白名单：

- `src/components/workflow/workflow-data.ts`
- `src/components/workflow/project-storage.ts`
- `src/components/workflow/canvas-persistence/workflow-document-hydration.ts`
- `src/components/workflow/desktop-asset-storage.ts`
- `scripts/verify-tauri-project-media-ref-hydration.mjs`
- `package.json`

Phase 2O-C 建议白名单：

- `src/components/workflow/image-result-asset.ts`
- `src/components/workflow/generation/image-generation-operation.ts`
- `src/components/workflow/expand/outpaint-operation.ts`
- `src/components/workflow/redraw/redraw-operation.ts`
- `src/components/workflow/canvas-operations/codex-api-image-payload-helpers.ts`
- `scripts/verify-tauri-generated-result-assets.mjs`
- `package.json`

Phase 2O-D 建议白名单：

- `src/components/workflow/crop/crop-command-executor.ts`
- `src/components/workflow/crop/crop-operation.ts`
- `src/components/workflow/canvas-operations/use-image-crop-runner.ts`
- `scripts/verify-tauri-crop-result-assets.mjs`
- `package.json`

Phase 2O-E 建议白名单：

- `src/components/workflow/canvas-operations/use-codex-generated-image-insert-actions.ts`
- `src/components/workflow/canvas-operations/codex-generated-image-payload-helpers.ts`
- `scripts/verify-tauri-codex-generated-image-history.mjs`
- `package.json`

## 明确不做

- 不删除 Electron 路线。
- 不把真实 API key 写入前端或文档。
- 不把图片写进 git、`public/minflow-*` 或 `.minflow-data`。
- 不在 `WorkflowCanvas.tsx` 里直接实现资产存储。
- 不改 provider/model mapping。
- 不改生图请求 payload。
- 不改 undo/redo/history 语义。

## 推荐下一步

先做 Phase 2M。它只解决“图片进入画布并可重启恢复”这一条最小闭环，是 Tauri asset storage 的最低风险入口。
