# Minflow Desktop Build

本文档记录 Minflow 的 Windows 桌面版开发、验证和打包方式。

当前保留两条桌面路线：

- 推荐路线：Tauri + Vite + WebView2，输出较小的 Windows EXE / NSIS 安装包。
- 兼容路线：Electron + Next.js standalone，保留原有 Web/Next server 能力。

Web 端运行方式不变：

```bash
npm.cmd run dev
```

默认页面仍然是：

```text
http://127.0.0.1:3020/studio/workflow
```

## 推荐：Tauri 桌面版

Tauri 桌面版使用独立入口：

```text
src-tauri/
src-tauri-ui/
vite.tauri.config.ts
```

它不会改动现有 Next.js Web 入口，也不会读取或打包 `.env.local`。

当前 Tauri 桌面壳已经接入：

- 项目列表 / ProjectHome
- 项目 JSON 存储 Rust commands
- API settings 脱敏状态读取
- 真实 `WorkflowCanvas` 桌面路由
- 懒加载画布 chunk，减少默认启动入口体积

当前仍未完成的高风险能力：

- 生图、扩图、重绘等 provider/API 执行链的 Rust 化
- 上传、素材、历史中涉及本地文件资产的完整迁移
- Agent / Codex sidecar 的桌面化适配
- 项目完整导出 / 导入包

这些能力应继续按小 Phase 迁移，不要一次性重写。

### Tauri 开发

```bash
npm.cmd run tauri:dev
```

该命令会启动 Vite 前端和 Tauri WebView2 窗口。

只启动 Tauri 前端预览：

```bash
npm.cmd run tauri:frontend:dev
```

Tauri 前端构建输出目录：

```text
D:\AI\Suju\Minflow\dist\tauri
```

### Tauri 验证

推荐在打包前运行：

```bash
npm.cmd run verify:tauri-desktop
npm.cmd run verify:tauri-project-storage
npm.cmd run verify:tauri-navigation
npm.cmd run verify:tauri-project-home
npm.cmd run verify:tauri-workflow-route
npm.cmd run verify:tauri-workflow-canvas
npx.cmd tsc --noEmit
npm.cmd run lint
npm.cmd run tauri:check
git diff --check
```

### Tauri 打包裸 EXE

```bash
npm.cmd run dist:win:tauri:exe
```

输出通常在：

```text
D:\AI\Suju\Minflow\src-tauri\target\release\minflow.exe
```

这个 EXE 是主程序本体，不是安装包。适合快速验证当前构建能否启动。

### Tauri 打包 Windows 安装包

```bash
npm.cmd run dist:win:tauri
```

这个脚本会先执行 `tauri build --no-bundle` 生成主程序 EXE，等待 `minflow.exe` 文件可写，再执行 `tauri bundle --bundles nsis` 生成安装包。这样可以避开 Windows 文件扫描或短暂占用导致的 Tauri `Failed to add bundler type to the binary` 警告。

输出通常在：

```text
D:\AI\Suju\Minflow\src-tauri\target\release\bundle\nsis\Minflow_0.1.0_x64-setup.exe
```

如果 `tauri build` 卡在下载 `nsis-*.zip`，通常是本机到 GitHub 的 Tauri bundler 工具下载问题。可以先运行 `dist:win:tauri:exe` 验证主程序，再单独处理 NSIS 工具缓存。

## 兼容：Electron 桌面版

Electron 路线仍保留，主要用于兼容当前完整 Next.js server 架构：

```text
Minflow.exe
  -> Electron main process
  -> 启动打包进资源目录的 Next.js standalone server
  -> 打开 http://127.0.0.1:<port>/canvas/projects
```

开发：

```bash
npm.cmd run dev:desktop
```

构建 Web / standalone：

```bash
npm.cmd run build:web
```

推荐 Electron 文件夹版：

```bash
npm.cmd run dist:win:folder
```

输出目录：

```text
D:\AI\Suju\Minflow\Minflow-portable
```

单文件 Electron portable EXE：

```bash
npm.cmd run dist:win
```

输出目录：

```text
D:\AI\Suju\Minflow\release
```

注意：Electron 单文件 portable EXE 每次启动会自解压，启动速度通常比文件夹版慢。

## 数据与密钥安全

不要把以下内容打包、提交或发给别人：

```text
.env.local
.env*
.minflow-data
.next
node_modules
.codex-runlogs
.playwright-cli
logs
public/minflow-*
真实生成图片
真实 API key / token / cookie
```

Tauri 和 Electron 路线都不应该把真实 API key 写进前端代码、打包配置或提交历史。

API key 迁移建议：

- 自己电脑之间迁移时，可以手动复制确认过的本地 settings 文件。
- 发给别人使用时，不要携带自己的 API key。
- 新电脑首次运行后，在 Minflow 设置页重新填写 API 平台、模型和 API key。

## 发布前人工检查

建议在另一台干净 Windows 电脑上检查：

- 应用能启动。
- 能打开项目列表。
- 能新建、保存、重新打开画布项目。
- API settings 不显示真实 key 明文。
- 填写 key 后，依赖外部 API 的能力再单独验证。
- 如项目引用本地图片或历史素材，需要确认素材迁移方案。

详细清单见：

```text
D:\AI\Suju\Minflow\docs\TAURI_CLEAN_WINDOWS_SMOKE.md
```

## 当前建议

短期继续推进 Tauri 路线，但不要删除 Electron 路线。

下一步优先级：

1. 继续拆 Tauri 下的本地文件资产能力。
2. 再迁移 API settings 的完整编辑与写入。
3. 最后处理生图、改图、Agent 等高风险执行链。

资产迁移计划见：

```text
D:\AI\Suju\Minflow\docs\TAURI_ASSET_STORAGE_MIGRATION_PLAN.md
```
