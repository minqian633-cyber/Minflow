# Tauri Desktop Gap Audit

## Latest Status (2026-06-19 17:04)

- Rebuilt the final Tauri EXE and NSIS installer with `npm.cmd run tauri:build`.
- Non-live release gate passed with `npm.cmd run verify:tauri-release-gate -- --out release\minflow-tauri-release-gate-nonlive-current`.
- Current non-live kit: `D:\AI\Suju\Minflow\release\minflow-tauri-release-gate-nonlive-current.zip`.
- Strengthened `verify:tauri-workflow-ui-smoke` to cover generated-image mediaRef blob fallback when `convertFileSrc` is unloadable, canvas panning during generation, font stack, Agent-triggered API image generation, and Codex sidecar chat desktop storage.
- `verify:tauri-release-cdp-launch` still fails in this Codex session before page automation starts (`ECONNREFUSED` to the WebView2 DevTools port). Do not treat paid/network final-EXE UI live smoke as verified until this preflight passes in a stable GUI session.
- A real-provider non-UI live attempt was blocked by network reachability: DNS for `apihost.cn` resolved, but TCP 443 failed from this environment, and Rust live main-flow stopped at provider model fetch before image generation.

本文件记录 Minflow Tauri / WebView2 桌面版的真实完成度。它不是宣传页，只用于回答一个问题：现在离“交给用户使用的完整桌面 EXE”还差什么。

更新日期：2026-06-19

## 当前结论

Tauri 路线已经从早期 Spike 进入“核心链路迁移 + 发布验收”阶段，但还不能宣称最终完成。

已经比较确定的部分：

- Web 版 Next.js 运行方式保留。
- Tauri / WebView2 静态桌面壳存在，Windows EXE 和 NSIS 安装包可生成。
- 项目读写、API 设置、provider 验证、模型拉取、AI reasoning、AI image、生成结果 mediaRef 存储、重启恢复等关键桥接已经有自动化覆盖。
- 最终 EXE 的 text-to-image UI live smoke 曾用临时 `apihost.cn` provider 跑通，覆盖生成中动画帧、画布拖动、生成后显示、mediaRef 持久化、重启后显示。
- 最终 EXE 的 API settings UI live smoke 曾跑通，覆盖真实设置面板、密钥不进 DOM、provider connection test、模型拉取、保存、重启恢复。

还不能宣称完成的部分：

- reference-image / image-to-image 的最终 EXE UI live smoke 脚本已经补上，但当前 Codex 会话的 EXE/WebView2 GUI 启动不稳定，尚未拿到完整通过结果。
- 干净 Windows 机器上的最终人工/自动化验收还未完成。
- Workflow Agent / Codex Agent 在最终 EXE 内的完整用户主流程仍需专项验收。
- 详情页、长图、下载类操作和所有图片编辑子流程仍需最终 EXE 级别回归。
- 首开速度和大 canvas chunk 仍是体验优化项，不是当前功能正确性的完成证明。

## 进度表

| 模块 | 当前状态 | 已经做到 | 还差什么 |
| --- | --- | --- | --- |
| Web 版兼容 | 完成 | Next.js Web 路线保留 | 发布前继续跑 Web build/lint |
| Tauri 构建 | 大部分完成 | `minflow.exe` 和 NSIS 安装包可验证 | 干净 Windows 最终验收 |
| 启动 / 首屏 | 部分完成 | `verify:tauri-release-launch` 可通过 WebView2 DevTools 判断启动 | 当前会话读不到窗口标题，干净 GUI 会话需复跑 |
| ProjectHome | 大部分完成 | 桌面首屏为项目首页，可打开真实项目 | 仍需干净机器人工核对 |
| WorkflowCanvas | 大部分完成 | 真实画布可进入，字体栈在 UI live smoke 中检查过 | 所有工具流还需最终 EXE 回归 |
| 项目存储 | 完成 | Rust commands 读写项目 JSON | 导入/导出跨电脑包仍是后续独立能力 |
| API settings | 完成 | 桌面读写、密钥占位、保存、测试连接、模型拉取已迁移 | 干净机器复跑 UI live |
| Provider / 模型 | 完成 | provider verify、model fetch、model-level connection 已有桌面 bridge | 真实 provider 异常场景继续补回归 |
| AI reasoning | 完成 | 桌面 reasoning bridge 和 runtime tests 已覆盖 | 视觉反推 UI 主流程仍需 EXE 回归 |
| AI image | 大部分完成 | 桌面生图 bridge、reference image multipart、chat image payload、结果 mediaRef 存储已覆盖 | reference-image 最终 EXE UI live 还未通过 |
| 生成结果显示 | 大部分完成 | text-to-image final EXE UI live 已验证生成后显示和重启恢复 | reference/edit/outpaint/redraw/crop 仍需 EXE 级回归 |
| 图片输入 / mediaRef | 大部分完成 | 上传/稳定图片源/项目 mediaRef hydration 有验证 | 跨电脑素材导出导入包未做 |
| Outpaint / Redraw / Crop | 部分完成 | adapter/storage 层验证存在 | 最终 EXE UI 主流程还要逐项跑 |
| API key 安全 | 大部分完成 | 设置读取返回占位；live smoke 检查 key 不进 DOM/项目文件 | 继续保持 release 日志和 runlog 不含真实 key |
| 字体 / 主题 | 部分完成 | UI live smoke 检查过画布字体栈不是默认 serif | 仍需干净机器截图核对 |
| Workflow Agent | 部分完成 | 部分 storage / adapter smoke 存在 | 最终 EXE 真实对话和画布执行链路未完成验收 |
| Codex Agent | 部分完成 | 部分 sidecar settings/runtime/session/history 脚本存在 | 用户机器上的 Codex runtime 可用性仍需专项 |
| 详情页 / 长图 | 未完成最终验收 | 部分 adapter 脚本存在 | 需要桌面 bridge 和最终 EXE 主流程回归 |
| 下载 / 导出 | 未完成最终验收 | 部分下载 adapter 存在 | 节点图片、资产、历史下载需桌面 UI 回归 |

## 最近已验证

本轮新增并提交：

- `verify:tauri-release-reference-ui-live-smoke`
- `verify:tauri-release-cdp-launch`
- `verify:tauri-release-gate -- --reference-ui-live`
- release launch smoke 改为优先等待 WebView2 DevTools，窗口标题/Responding 改成诊断信息，减少当前自动化会话误判。
- final EXE UI live smoke 和 API settings UI live smoke 增加 WebView2 CDP 连接重试，并避免启动后先等待不可观察的窗口标题。

本轮通过：

- `node --check` for modified smoke scripts
- `npm.cmd run lint`
- `npx.cmd tsc --noEmit`
- `git diff --check`
- `npm.cmd run verify:tauri-release`
- `npm.cmd run verify:tauri-ai-image`
- `npm.cmd run verify:tauri-ai-image-runtime`
- `npm.cmd run verify:tauri-generated-assets`
- tracked files and `.codex-runlogs` text scan did not contain the temporary live API key prefix.

本轮未通过：

- `npm.cmd run verify:tauri-release-reference-ui-live-smoke`
- `npm.cmd run verify:tauri-release-cdp-launch`
- `npm.cmd run verify:tauri-release-launch` is usable as a basic EXE/WebView2 preflight, but window-title probing remains unavailable in the current Codex session.

失败点发生在 WebView2 CDP attach 阶段，reference-image smoke 没有进入画布页面，也没有开始真实 API 生图调用。当前判断：这是本会话 EXE/WebView2 GUI 自动化环境不稳定，不是 reference-image 业务链路已经失败。

## 下一步顺序

1. 在 GUI 稳定的本机会话复跑不计费 preflight：`npm.cmd run verify:tauri-release-launch` 和 `npm.cmd run verify:tauri-release-cdp-launch`。
2. 用临时 provider 复跑最终 EXE live smoke：
   - `npm.cmd run verify:tauri-release-ui-live-smoke`
   - `npm.cmd run verify:tauri-release-reference-ui-live-smoke`
   - `npm.cmd run verify:tauri-release-api-settings-ui-live-smoke`
3. 如果三条 UI live 都通过，再跑完整 release gate 并打 clean Windows acceptance kit。
4. 进入图片编辑子流程最终 EXE 回归：crop、outpaint、redraw、visual reverse、detail page。
5. 最后处理 Agent：先 Workflow Agent，再 Codex Agent，不把 Agent 当作图片生成主链路的前置条件。

## 原则

- 不再把“脚本存在”当作“用户可用”。
- 不再让 Min 手工先测半成品；高风险主流程必须先有自动化或明确阻断记录。
- 任何 live smoke 没有进入 API 调用前失败，都必须写清楚失败阶段，不能算 provider 或画布失败。
- 任何最终 EXE 功能只有在真实 GUI + 临时 API + 重启恢复闭环跑通后，才标记为最终可验收。
