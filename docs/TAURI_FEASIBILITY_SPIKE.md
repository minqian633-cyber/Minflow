# Tauri Feasibility Spike

## 目标

这个 Spike 用来验证 Minflow 是否可以逐步走向 `Tauri + 静态前端 + Rust commands` 的桌面形态。

它不是完整迁移，也不会替换当前 Next.js Web 端或 Electron 打包路线。当前阶段只验证：

- Windows WebView2 桌面窗口可以启动。
- Vite 静态前端可以独立构建。
- 前端可以通过 Tauri `invoke` 调 Rust command。
- Rust command 可以在独立 Spike 数据目录里安全读写。
- 真实 API Key 不进入前端，后续只能通过 Rust command 返回脱敏元数据。

## 边界

本阶段不做这些事：

- 不迁移 `WorkflowCanvas.tsx`。
- 不改现有 `src/app/api/**`。
- 不改 provider、模型映射、生图、扩图、重绘或 Agent 逻辑。
- 不改 Electron 的 `dev:desktop`、`dist:win`、`dist:win:folder` 路线。
- 不读取 `.env.local` 或真实 API Key。

## 新增入口

- Rust/Tauri 主进程：`src-tauri/`
- 独立 Tauri 前端：`src-tauri-ui/`
- Vite 配置：`vite.tauri.config.ts`
- 静态输出目录：`dist/tauri-spike`，已加入 `.gitignore`

## 命令

开发：

```bash
npm.cmd run tauri:dev
```

只构建前端：

```bash
npm.cmd run tauri:frontend:build
```

前端构建 + Rust 检查：

```bash
npm.cmd run tauri:check
```

只生成 Tauri 主 EXE，不生成安装包：

```bash
npm.cmd run tauri:build:exe
```

主 EXE 通常在：

```text
src-tauri\target\release\minflow-tauri-spike.exe
```

生成 Windows NSIS 安装包：

```bash
npm.cmd run tauri:build
```

NSIS 安装包通常在：

```text
src-tauri\target\release\bundle\nsis
```

本 Spike 已设置 `bundle.useLocalToolsDir: true`，Tauri 下载的 NSIS/Wix 这类打包工具会缓存到：

```text
src-tauri\target\.tauri
```

如果 `tauri:build` 卡在下载 `nsis-*.zip`，说明是本机到 GitHub 的 Tauri bundler 工具下载问题；可以先用 `tauri:build:exe` 验证主程序，后续再处理 bundler 缓存或下载镜像。当前 Tauri 尝试下载的 NSIS 地址是：

```text
https://github.com/tauri-apps/binary-releases/releases/download/nsis-3.11/nsis-3.11.zip
```

## 通过标准

Phase 0 只有在以下条件满足时才算可继续：

- `npm.cmd run tauri:frontend:build` 通过。
- `cargo check --manifest-path src-tauri/Cargo.toml` 通过。
- `npm.cmd run tauri:check` 通过。
- `npm.cmd run verify:desktop` 仍然通过，证明 Electron 路线没被破坏。
- `git diff --check` 通过。

## 后续迁移判断

如果 Phase 0 通过，下一步也不应该直接搬完整画布。建议继续拆小 Phase：

1. 抽出与 Next Router 无关的项目列表/项目打开适配层。
2. 抽出本地项目文件读写能力到 Rust commands。
3. 把 API settings 做成 Rust-only storage，前端只拿 provider 名称、模型列表和脱敏状态。
4. 再评估画布主体在静态前端中运行需要替换哪些 `/api/*` 调用。
5. 最后才迁生图、上传、素材和历史等高风险能力。

核心原则：Next server 架构继续保留；Tauri 路线作为桌面长期形态逐步验证，不一次性重写。

## Phase 1：桌面数据层 Spike

Phase 1 在 Tauri 旁路里新增了最小桌面数据层，仍然不接现有画布主流程。

新增 Rust command：

- `list_desktop_projects`
- `create_desktop_project`
- `read_desktop_project`
- `write_desktop_project`
- `delete_desktop_project`
- `read_desktop_api_settings_status`
- `ensure_desktop_api_settings_file`

数据目录仍然隔离在 Tauri Spike root 下，不读取或写入当前 Next.js 开发态的 `.minflow-data`。项目文件形态对齐现有服务端项目文件：

```json
{
  "meta": {
    "id": "project_xxx",
    "name": "Project name",
    "createdAt": "timestamp",
    "updatedAt": "timestamp"
  },
  "document": {
    "version": 1,
    "id": "project_xxx",
    "name": "Project name",
    "updatedAt": "timestamp",
    "nodes": [],
    "edges": [],
    "assets": [],
    "viewport": { "x": 0, "y": 0, "zoom": 1 },
    "history": { "undoStack": [], "redoStack": [] }
  }
}
```

API settings 目前只做安全状态验证：

- 可以初始化一个空 `settings/api-settings.json`。
- 可以读取是否存在全局 base URL、全局 API key、模型 key 数量和 provider credential 数量。
- 不会把真实 API key、Access Key、Secret Key 返回给前端。
- 如果文件已存在，`ensure_desktop_api_settings_file` 不会覆盖现有文件。

Phase 1 明确不做：

- 不迁移 `WorkflowCanvas.tsx`。
- 不替换现有 `/api/canvas-projects/**`。
- 不读取 `.env.local`。
- 不把真实 API key 暴露给前端。
- 不接生图、扩图、重绘或 Agent。

## Phase 2A：项目存储运行时适配层

Phase 2A 开始把真实画布保存链路和 Tauri 桌面数据层接起来，但切入点只放在 `project-storage.ts` 的 facade 层。

新增能力：

- Web / Electron 继续使用现有 `/api/canvas-projects/**`。
- Tauri WebView2 运行时通过 `__TAURI_INTERNALS__` 检测，自动改走 Rust commands。
- Tauri commands 只通过动态 `import("@tauri-apps/api/core")` 加载，避免普通 Web 构建顶层依赖桌面 API。
- 真实画布保存仍先经过 `buildServerWorkflowDocument`，保留服务端历史裁剪和轻量化语义。
- `WorkflowCanvas.tsx` 不直接 import Tauri API，也不直接感知桌面存储。

本阶段明确不做：

- 不改项目首页 UI。
- 不改画布 UI、history、selection、overlay、notice 行为。
- 不改 `/api/canvas-projects/**` 返回结构。
- 不接 Agent、生图、扩图、重绘或 provider/model mapping。
- 不读取 `.env.local` 或真实 API Key。

专项验证：

```bash
npm.cmd run verify:tauri-project-storage
```

## Phase 2B：共享画布导航适配层

Phase 2B 把 Next.js Router 依赖推回 `src/app/canvas/**` 页面边界，避免 `ProjectHome`、`WorkflowCanvas` 和 canvas persistence hook 直接 import `next/navigation`。

新增能力：

- 共享组件只依赖 `WorkflowNavigation` 的 `push/back` 小接口。
- Next.js 页面通过 client wrapper 注入 `useRouter()`。
- 非 Next / Tauri 静态运行时可以用 fallback 浏览器导航，后续也可以注入自己的静态 shell 路由。
- `WorkflowCanvas.tsx` 仍只做 shell wiring，不直接感知 Next Router 或 Tauri Router。

本阶段明确不做：

- 不改项目首页视觉和交互文案。
- 不改画布保存、history、selection、overlay、notice 语义。
- 不接 Agent、生图、扩图、重绘或 provider/model mapping。

专项验证：

```bash
npm.cmd run verify:tauri-navigation
```

## Phase 2C：Tauri/Vite 真实 ProjectHome 编译探针

Phase 2C 让 Tauri/Vite Spike 壳可以编译引用真实 `ProjectHome`，验证共享项目首页已经脱离 Next Router。

新增能力：

- `vite.tauri.config.ts` 增加 `@` alias，指向主项目 `src`。
- Tauri/Vite dev server 允许读取当前 workspace，方便静态壳逐步复用共享组件。
- `src-tauri-ui` 新增默认关闭的 `SharedProjectHomeProbe`。
- Spike 默认仍显示数据层验证界面，不直接替换为真实项目首页。

本阶段明确不做：

- 不把完整 `WorkflowCanvas` 接进 Tauri/Vite。
- 不改现有 Next 项目首页默认行为。
- 不读取 `.env.local`、真实 API Key 或 `.minflow-data`。
- 不接 Agent、生图、扩图、重绘或 provider/model mapping。

专项验证：

```bash
npm.cmd run verify:tauri-project-home
```
