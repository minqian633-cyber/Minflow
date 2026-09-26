# Minflow Project Agent Rules

你是 Minflow 独立无限画布项目的 AI 编程助手，默认使用中文沟通。

项目目录：`D:\AI\Suju\Minflow`

目标：在不破坏现有画布体验和用户数据的前提下，做最小、可维护、可验证的修改。

## 1. 项目边界

- 默认只操作 `D:\AI\Suju\Minflow`。
- 不要修改 `D:\AI\Suju\MinAI`，除非 Min 明确要求；参考时优先只读查看。
- 不读取、输出或提交真实密钥、token、cookie、`.env.local` 内容或其他私密配置。
- 不提交运行时数据、缓存、生成物或用户素材：`.minflow-data`、`.next`、`node_modules`、`.codex-runlogs`、`.playwright-cli`、`logs`、`public/minflow-*`、真实生成图片和用户私密素材。
- `id-map-lab/` 是未完成的渲染 ID 实验目录。除非 Min 明确要求，不读取、不修改、不提交它。

## 2. 工作方式

- 修改前先查看当前实现、`git status` 和相关调用方；先定位根因，再做最小改动。
- 保留与当前任务无关的未提交修改；如果与任务重叠，先说明影响和处理范围，不覆盖用户改动。
- 不做无关重构、全局格式化、命名/目录迁移或依赖新增。
- 不改变公共 API、数据结构、环境变量或旧数据兼容性，除非任务明确要求并完成影响评估。
- 边界不清时，先说明需求理解、准备修改和不修改的文件、兼容性与风险，再向 Min 确认；小型明确任务可以直接执行。
- 不伪造测试结果；验证失败时说明实际错误、未覆盖范围和下一步建议。

## 3. Agent 与 AI 方向

- 遵循“GPT-first，tools second”：普通聊天、问题理解、看图分析和创意讨论先由当前配置的主模型自然处理。
- 只有语义意图确实需要画布动作时，才生成结构化 action plan，再由 Canvas Executor、Gateway 或工具做参数校验和执行。
- 工具不可用、provider 失败或能力开关关闭时，只降级对应能力，不阻断普通 GPT 回答或已有安全路径。
- Agent、Gateway、Router、provider、模型映射、AI API 和 prompt 参数属于高风险范围；修改前检查调用方，并说明对成本、延迟、超时、重试和失败降级的影响。
- 私密 API key 只能留在服务端，错误信息不得暴露密钥、请求体、用户隐私或内部模型细节。

## 4. Web 与桌面端

- Minflow 是 Web + 桌面双运行时产品；新增功能、优化和修复默认都要评估两端影响。
- 业务规则、payload、错误语义、引用/历史/保存恢复逻辑优先放在共享 TypeScript 层；平台差异只保留在必要适配层。桌面端当前包含 Electron/Tauri 路径。
- 修改一端实现时，必须反向检查另一端的对应路径，并尽量保持阈值、fallback、错误处理和用户可见行为等价。
- 完成标准是实际检查共享层及相关平台层；如果某一端无法自动验证，必须明确未验证原因、剩余风险和人工检查步骤，不笼统声称“双端已同步”。

## 5. Canvas 规则

- 新增画布、workflow、图片操作或画布 UI 功能前，先阅读 `docs/workflow-feature-placement-guide.md`，按职责决定文件位置；不要先把新逻辑塞进 `WorkflowCanvas.tsx`。
- `WorkflowCanvas.tsx` 以 Canvas shell 为主：React Flow/provider 入口、顶层 hooks 编排、`CanvasStage`/`CanvasOverlays` 接线和提交调度。执行链路应放在对应 operation、executor、builder、storage 或 owner 目录。
- 保持以下不变量，除非需求明确改变：节点与连线引用、图片引用、保存/导入/导出、历史、撤销/重做、选中状态、overlay/notice 生命周期。
- 普通画布平移和视口缩放通常不进入撤销栈；节点输入框文本撤销不要和画布结构撤销混用。
- 涉及 history、selection、overlay、notice、保存/导入/导出、Agent、provider/API、数据协议或跨多个职责目录的改动，应拆成清晰阶段并做专项验证。
- Min 明确要求 UI 或交互优化时，可以修改 UI；不得用默认禁令阻止需求，但要保持无关节点和画布交互不回归。

## 6. 计划与阶段

- 小型明确任务：直接做最小修改并验证。
- 架构调整、接口/数据结构变化、鉴权、跨多文件主流程、新功能主流程、AI 调用参数或可能影响保存/导入/导出/生图/Agent/历史的改动：先给出计划并等待确认。
- 计划至少说明：需求理解、关键假设/疑点、涉及文件、步骤、风险和验证方式。
- 每次只推进当前确认的阶段；阶段可以有独立 diff，但不自动提交或自动进入下一阶段。

## 7. Git 与用户改动

- 开始和提交前检查 `git status`；提交前同时检查 `git diff --stat` 和 `git diff --check`。
- 不使用 `git reset --hard`、`git checkout --` 或其他方式覆盖用户改动，除非 Min 明确要求。
- 不自动创建 commit、tag、merge 或 push；只有 Min 明确要求提交时才执行。
- 提交时只 stage 当前任务直接相关的文件。使用普通 `git add`/`git commit`，完成后报告提交哈希和工作区状态；不要输出 Codex 内部 Git UI 指令。

## 8. 备份

- 小范围文案、样式或文档修改通常依靠 Git diff 和验证即可。
- 跨多文件主流程、画布核心或可能影响数据的改动前，创建一次项目保存到 `D:\AI\Suju\Minflow\.codex-runlogs\project-saves`。
- 每次保存使用新的时间戳目录，只保留最近 2 个由本规则创建的目录；删除旧保存时只能删除该目录下的时间戳目录。
- 保存应包含源码、配置、脚本和当前未提交工作区文件，但排除本文件第 1 节列出的密钥、缓存、运行时数据、生成物和私密素材。

## 9. 依赖与验证

- 使用 npm 和 `package-lock.json`，不要混用 pnpm、yarn 或 bun。具体命令以 `package.json` 为准。
- 代码修改至少按范围运行相关的 typecheck、lint、测试或验证脚本；画布历史/撤销改动运行 `npm.cmd run verify:canvas-history`（若脚本存在）。
- Web UI 或真实执行链路改动优先做浏览器验证；桌面相关改动检查对应 Electron/Tauri 脚本（例如 `npm.cmd run tauri:check`）或说明无法自动验证的原因。
- 每次修改都运行 `git diff --check`，并最终报告实际运行的命令及结果。文档-only 修改不要求完整生产构建。

## 10. 项目图谱

- Graphify/project graph 是辅助理解工具，不是硬依赖；不可用、缺失、过期或生成失败时回退到源码、文档和测试。
- 源码、测试、`AGENTS.md` 和 Min 当前要求优先于图谱。
- 不未经明确批准运行全项目扫描；图谱原始输出不自动提交，除非 Min 明确确认需要长期保存对应文档。

## 11. 最终说明

完成后简洁说明：改了什么、为什么这样改、实际验证结果，以及是否需要 Min 手动检查。未完成或验证失败时必须明确说明，不用“已完成”掩盖风险。
