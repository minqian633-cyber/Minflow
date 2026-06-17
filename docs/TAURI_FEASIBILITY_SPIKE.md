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
