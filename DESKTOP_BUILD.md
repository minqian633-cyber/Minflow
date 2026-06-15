# Minflow Desktop Build

本文档记录 Minflow Windows 桌面版的开发、打包和分发方式。当前桌面版采用 Electron + Next.js standalone，不使用 Next.js static export。

## 架构说明

Minflow 不是纯静态前端项目。项目包含 Next.js API Routes、本地项目保存、上传下载、图片处理和 AI API 代理能力，因此不能使用 `output: "export"`。

桌面版运行方式如下：

```text
Minflow.exe
  -> Electron main process
  -> 启动打包进资源目录的 Next.js standalone server
  -> 打开 http://127.0.0.1:<port>/canvas/projects
```

Web 端运行方式保持不变，桌面端只是增加一条本地应用入口。

## 开发桌面版

```bash
npm.cmd run dev:desktop
```

该命令会同时启动：

- Next.js dev server: `http://127.0.0.1:3020`
- Electron 窗口: `http://127.0.0.1:3020/canvas/projects`

如果只开发 Web 端，仍然使用：

```bash
npm.cmd run dev
```

## 构建 Web / standalone

```bash
npm.cmd run build:web
```

`build:web` 是现有 `npm run build` 的别名。构建会生成 `.next/standalone`，并运行 `scripts/sanitize-next-standalone.mjs` 清理不应进入桌面包的运行时数据引用。

## 打包 Windows 桌面版

```bash
npm.cmd run dist:win:folder
```

该命令会执行：

1. 设置 Electron 下载镜像源 `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`
2. `npm run desktop:build`
3. `electron-builder --dir`
4. `npm run portable:package`

推荐输出目录：

```text
D:\AI\Suju\Minflow\Minflow-portable
```

推荐分发整个 `Minflow-portable` 文件夹，而不是单个 portable EXE。文件夹版不需要每次启动时自解压，启动速度明显更稳定。

如果确实需要单文件 portable EXE，可以运行：

```bash
npm.cmd run dist:win
```

单文件输出目录：

```text
D:\AI\Suju\Minflow\release
```

如果需要使用 Electron 官方下载源，可以直接运行：

```bash
npm.cmd run desktop:dist
```

## 整理 portable 分发文件夹

生成 `release\win-unpacked` 后，可以运行：

```bash
npm.cmd run portable:package
```

默认输出：

```text
D:\AI\Suju\Minflow\Minflow-portable
```

该脚本会把 `release\win-unpacked` 复制成：

```text
Minflow-portable\
  Minflow.exe
  resources\
  locales\
  *.dll
  data\projects\
```

并创建空项目数据目录：

```text
Minflow-portable\data\projects
```

`portable:package` 不会自动复制开发环境里的 `.minflow-data/projects`。如需迁移项目，请手动复制经过确认的项目 JSON 文件。

## 数据目录

开发环境默认项目数据目录：

```text
D:\AI\Suju\Minflow\.minflow-data
```

folder portable 运行时默认数据目录：

```text
Minflow-portable\data
```

如果直接运行 `release\win-unpacked\Minflow.exe`，只有当同级存在 `data` 目录时才会使用同级数据目录；否则会回退到系统用户数据目录。推荐使用 `portable:package` 生成完整文件夹后再分发。

## 不会打包的内容

桌面包不应包含以下本地数据或私密内容：

```text
.env.local
.env*
.minflow-data
.next cache outside build output
node_modules development tree
.codex-runlogs
.playwright-cli
logs
public/minflow-*
真实生成图片
真实 API key / token / cookie
```

`package.json` 的 `build.extraResources` 和 `next.config.ts` 的 tracing excludes 已经排除了这些运行时数据。

## API Key 注意事项

不要把 API key 写死进前端、Electron main process 或打包配置。

推荐做法：

- 开发机使用 `.env.local` 或设置页保存本地配置。
- 分发给其他电脑时不携带 `.env.local`。
- 新电脑首次运行后，在 Minflow 设置页重新填写 API 平台、模型和 API key。
- 如果手动复制了 `data/settings/api-settings.json`，该文件可能包含真实 API key，只能用于自己的电脑迁移，不要直接发给别人。

当前 API settings 接口返回给前端时会用占位值隐藏已保存 key，避免直接暴露真实 key。

## 建议验证命令

打包前至少运行：

```bash
npm.cmd run verify:desktop
npx.cmd tsc --noEmit
npm.cmd run lint
git diff --check
```

实际打包：

```bash
npm.cmd run dist:win:folder
```

打包后建议在另一台干净 Windows 电脑上检查：

- 能打开项目列表。
- 能新建、保存、重新打开画布项目。
- 能上传或粘贴图片。
- 能配置 API settings。
- 生图、扩图、重绘等需要外部 API 的功能在填写 key 后可用。

## 常见问题

### 为什么不使用 static export？

Minflow 依赖服务端 API、本地文件读写和 `sharp` 图片处理。static export 会移除这些服务端能力，导致保存、上传、生图代理和媒体读取等功能不可用。

### 为什么不推荐单文件 portable EXE？

electron-builder 的单文件 portable EXE 每次启动会先自解压 Electron 和应用资源。Minflow 包体较大时，启动会明显变慢。文件夹版已经提前解压好，双击 `Minflow-portable\Minflow.exe` 会更快。

### 为什么 portable 包可能比普通网页大？

Electron 会携带桌面运行环境。当前选择 Electron 是为了最小改动保留现有 Next.js 服务端能力。若后续追求更小体积，可单独评估 Tauri + 静态前端 + 本地后端重写方案。

### 能不能把已有项目一起打包给别人？

可以，但不建议自动打包全部本地数据。优先只复制确认要迁移的项目 JSON。若项目引用了本地图片或历史素材，后续应单独实现“项目完整导出 / 导入包”功能。
