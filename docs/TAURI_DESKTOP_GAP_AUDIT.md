# Tauri Desktop Gap Audit

这份文档记录当前 Minflow Tauri 桌面版的真实完成度。
目的只有一个：把“已经能用”“部分能用”“当前不能测”的边界说清楚，避免再把半成品当正式桌面版验收。

## 结论

当前 Tauri 版是迁移 Spike，不是完整桌面产品。
它已经做到：

- 能启动 Windows EXE
- 能打开真实 `ProjectHome`
- 能进入真实 `WorkflowCanvas`
- 能用 Rust commands 做部分本地项目/素材/历史存储

它还没有做到：

- API settings 完整桌面化
- provider/model 拉取完整桌面化
- Codex Agent 完整桌面化
- Workflow Agent 完整桌面化
- 生图 / 扩图 / 重绘 / 详情页生成完整桌面化
- 与 Web 端完全一致的字体和主题体系

## 当前状态表

| 模块 | 状态 | 当前做到的 | 还缺什么 |
|---|---|---|---|
| 启动 / 首屏 | 完成 | EXE 可启动，默认首屏已从诊断页改回项目首页 | 仍需更完整的桌面首屏验收 |
| ProjectHome | 完成 | 可打开共享 ProjectHome 组件 | 还没做完整 UI/交互验收 |
| WorkflowCanvas 壳 | 部分完成 | 能进入真实画布 | 大量功能仍依赖 Next API |
| 项目存储 | 大部分完成 | Rust commands 已接项目读写 | 导入 / 导出 / 迁移边界还要继续补 |
| 素材 / 历史存储 | 部分完成 | 已有本地 asset/history 适配 | 面板级完整回归还没做完 |
| 图片输入 / 稳定图片源 | 部分完成 | Tauri 下已有本地素材落盘桥 | 还需更完整的重启和回显验证 |
| 生成结果资产化 | 部分完成 | 部分生成结果可落本地资产 | 还没把所有生成链路统一打通 |
| API settings | 部分完成 | 只能读取安全状态、初始化空配置 | 真实保存 / 测试连接 / 拉模型仍不完整 |
| provider / 模型拉取 | 缺失 | 目前仍依赖 `/api/api-settings/providers/fetch-models` | 需要桌面 bridge 或本地后端 |
| Codex Agent | 缺失 | 仍走 `/api/codex-sidecar/*` | 静态 Tauri 下没有对应服务端 |
| Workflow Agent | 缺失 | 仍走 `/api/workflow-agent/run` | 需要桌面端本地执行层 |
| 生图 / 扩图 / 重绘 | 缺失 | 前端仍请求 `/api/ai/image`、`/api/ai/outpaint` | 需要桌面可用 AI bridge |
| 详情页 / 长图 | 缺失 | 仍走 `/api/generate-screen`、`/api/workflow/long-image-stitch` | 未迁移 |
| 字体 / 主题一致性 | 部分完成 | Tauri 壳已有独立样式 | 与 Web 端字体、主题变量还不一致 |

## 现有验证脚本能说明什么

这些脚本通过，只能说明对应的桌面适配边界存在：

- `verify:tauri-project-storage`
- `verify:tauri-asset-storage`
- `verify:tauri-asset-history`
- `verify:tauri-generated-assets`
- `verify:tauri-crop-assets`
- `verify:tauri-codex-history`
- `verify:tauri-project-home`
- `verify:tauri-workflow-route`
- `verify:tauri-workflow-canvas`

它们不能说明：

- API settings 已经完整可用
- 模型拉取已经完整可用
- Agent 已经完整可用
- 生图 / 扩图 / 重绘已完整可用
- 字体和 Web 完全一致

## 下一步顺序

| 优先级 | 阶段 | 目标 | 结果 |
|---|---|---|---|
| P1 | API Settings Desktop Bridge | 让读取、保存、测试连接、模型列表走桌面可用路径 | 桌面版才有真正可用的模型配置入口 |
| P2 | Provider / Model Fetch Bridge | 把拉模型和验证 provider 能力迁到桌面侧 | 解决“模型拉不下来” |
| P3 | AI Request Bridge | 让 image / outpaint / reason / detail generation 具备桌面可用后端 | 生成链路才能继续测 |
| P4 | Agent Bridge 决策 | 明确 Codex / Workflow Agent 在桌面端的运行形态 | 解决 Agent 连接失败 |
| P5 | 字体与主题对齐 | 收敛 Tauri 壳和 Web 端视觉差异 | 让桌面版看起来像同一个产品 |

## 当前测试原则

- 不要再把当前包当成完整桌面版验收包。
- 只要某个能力还依赖 Next API，就不能把它当作 Tauri 完成。
- 用户测试前，必须先标明该能力已经迁移完成，或者明确提示它仍是降级/未完成状态。

