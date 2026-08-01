# Minflow 原生 Agent GPT-first 图片生成 MVP

状态：Phase 0 可执行规格
日期：2026-08-01
宿主：现有画布原生 Agent

## 1. 决策

本 MVP 不新建第三个 Agent，也不替换现有画布或图片生成系统。

实施对象是现有画布原生 Agent：保留 Agent 窗口、图片引用、画布 Patch、图片生成 Executor、项目存储及 Web/Tauri 适配；重构其内部决策顺序，让已接入的 GPT-5.5 / GPT-5.6 成为第一响应大脑，规则、Gateway 和工具退回校验与执行位置。

现有 Codex Agent 保持独立，MVP 不修改其运行逻辑。

## 2. 产品原则

1. GPT-first，tools second。
2. 用户使用自然语言表达目标，不需要说“画布”“节点”或工具名。
3. 大脑负责理解、看图、分析、形成自然回复和结构化动作；程序只负责上下文组装、Schema 校验、安全保护、参数映射和执行。
4. 普通聊天、问题、看图分析和创意讨论必须先由大模型自然回答；没有画布执行意图时，不得调用画布工具。
5. 工具不可用只能降级对应工具，不能阻断普通 GPT 回答。
6. 用户可见回复不得暴露原始思维链、内部路由名、请求体、密钥或模型内部细节。

## 3. MVP 范围

### 3.1 包含

- 普通聊天与图片问题的自然回答。
- 纯文字生成新图片。
- 基于一张或多张有序参考图生成新图片。
- “这张不高级”等分析型请求：先展示诊断和优化方案，不自动生成。
- “按这个方案生成”等自然确认。
- “直接优化并生成”等明确授权后直接执行。
- 一次生成 1 至 8 个独立图片节点。
- 所有节点、提示词、参数和引用连线先落画布，再开始第一条图片 API 请求。
- 图片 API 并发固定为 1，结果逐节点回填。
- 部分失败继续后续节点，不自动重试。
- 停止、轮次结束、对话恢复、待确认方案恢复和结果谱系。
- Web 与 Tauri 桌面端等价行为。

### 3.2 不包含

- 裁剪、扩图、局部重绘等全部画布工具的 GPT-first 接管。
- 跨应用关闭仍在后台继续的持久生图任务。
- 长期语义记忆、RAG、知识库、MCP、多 Agent、插件市场。
- Agent 人格选择器。
- provider、计费、生图 API 或模型映射重构。
- Codex Agent 改造。
- `WorkflowCanvas.tsx` 内新增 Agent 功能实现。

## 4. 当前基线与已确认缺口

| 领域 | 当前能力 | MVP 缺口 |
| --- | --- | --- |
| 顶层决策 | `agent-orchestrator.ts` 串联 Semantic Planner、Visual Planner、Gateway、Router 和 fallback | 正常用户意图的决定权分散，需收敛为一个 Brain Turn |
| 自然语言 | 已有 LLM Planner | 仍存在显式关键词纠正和规则抢答 |
| 引用图 | 当前消息引用顺序基本可保留 | 需要把有序 ID 作为正式执行协议并在请求前校验 |
| 节点与连线 | `applyAgentPatches` 可先应用 Patch 再执行工具 | 需要原子预创建整个批次及统一运行状态 |
| 数量 | 面板 1x/2x/4x/8x 映射到图片请求 `count` | MVP 要求 N 个独立节点、每节点固定一张，必须拆分批次数量与单节点数量 |
| 并发 | 多个图片工具调用当前可并行 | MVP 要求同一 Agent 轮次串行请求、逐张回填 |
| 停止 | Codex Agent 有停止入口 | 原生 Agent 尚未完整接入停止行为 |
| 持久化 | 对话和运行历史可保存 | `queued/running/requires_confirmation` 重启后会被归一为中断；尚无正式 Pending Plan 和谱系协议 |
| 双端 | Web route 与 Tauri adapter 复用共享 Orchestrator | 新 Brain 协议、编译器和状态机必须继续留在共享 TypeScript 层 |

## 5. 目标运行链路

```text
用户消息（文字 + 有序引用图）
  -> Turn Intake（本轮不可变快照 + 每会话运行锁）
  -> Brain Context（对话、真实图片、Pending Plan、谱系）
  -> GPT Brain（自然回复 + 结构化决策）
  -> Brain Output Validator
       reply / clarify / propose -> 持久化并回复，不改画布
       execute                   -> Canvas Action Compiler
  -> Canvas Preflight
  -> 一次提交全部节点、提示词、参数、引用数组与连线
  -> Generation Batch Runner（concurrency = 1）
  -> 逐节点回填 succeeded / failed / cancelled
  -> 全部终态
  -> 简短总结并结束本轮
```

每个 Agent 会话同时只能有一个活动轮次。运行期间禁止提交新的 Agent 消息，避免上下文、节点和运行历史发生竞争。

## 6. 职责边界

### 6.1 Brain

Brain 接收：

- 当前用户原始文字。
- 当前消息明确引用的真实可读图片，顺序不变。
- 当前提交时明确选择的目标图片。
- 必要的最近对话。
- 最新 Pending Plan。
- 最近生成结果和原始参考图谱系。

Brain 负责：

- 自然语言和模糊表达的语义理解。
- 看图分析。
- 决定 `reply | clarify | propose | execute`。
- 编写用户可见自然回复。
- 编写候选提示词或最终提示词。
- 判断本轮应使用哪些已提供的参考图及其顺序。
- 判断是新生成、继续优化上一张，还是回到原始参考图重新分支。

Brain 不负责：

- 直接创建节点或调用图片 API。
- 修改用户在 Agent 面板选择的生图模型、比例、分辨率和质量。
- 生成不存在的节点 ID。
- 决定 provider 密钥、计费或重试策略。

### 6.2 Brain Output Validator

- 严格验证结构化输出。
- 节点 ID 必须属于本轮允许集合。
- 引用顺序不得被排序或去重后重排。
- 生成数量限制为 1 至 8。
- `execute` 必须存在可用最终提示词。
- 必需参考图缺失或不可读时不得执行。
- 校验失败时画布保持不变，优先退回自然回答或澄清。

### 6.3 Canvas Action Compiler

- 把高层 `generate_images` 动作编译为节点、引用和工具调用。
- 在确认执行的当前时刻读取 Agent 生图设置快照。
- 解析最终批次数量。
- 为每个输出节点生成稳定 `runId`、`batchId` 和 `batchItemId`。
- 每个节点固定 `multiplier = "1x"`。
- 不修改 provider/API/model mapping。

### 6.4 Canvas Executor

- 校验目标和参考节点仍存在。
- 原子提交整个批次的节点与连线。
- 只在提交成功后启动图片请求。
- 串行执行现有图片生成 Executor。
- 保持历史、节点引用和生成结果同步。

## 7. Brain 协议草案

```ts
type AgentBrainDecision = "reply" | "clarify" | "propose" | "execute";

type AgentBrainLineageMode =
  | "fresh"
  | "refine_latest"
  | "reuse_original_references"
  | "explicit_references";

interface AgentBrainTurnPlan {
  decision: AgentBrainDecision;
  assistantReply: string;
  intentSummary: string;
  confidence: number;
  contextUsage: {
    orderedReferenceNodeIds: string[];
    targetNodeId?: string;
    lineageMode: AgentBrainLineageMode;
  };
  pendingPlan?: {
    type: "generate_images";
    candidatePrompt: string;
    variationDirections?: string[];
  };
  action?: {
    type: "generate_images";
    finalPrompts: string[];
    requestedCount?: number;
    orderedReferenceNodeIds: string[];
    lineageMode: AgentBrainLineageMode;
  };
}
```

用户可见回复不能反向解析成工具指令。只有通过 Schema 和上下文白名单校验的 `action` 才能进入执行器。

## 8. 上下文优先级

1. 当前消息明确引用/附加的图片，严格按引用顺序。
2. 用户提交消息时明确选择的目标图片。
3. 最新 Pending Plan 关联的目标与来源。
4. 最新生成结果谱系，仅在当前话语确实指向上一轮结果时使用。
5. 普通画布环境选择不得自动污染新的纯文字生图。

当存在多个同等合理的上一轮输出，而用户没有引用或选定目标时，Brain 必须自然澄清，不得随机选择。

## 9. 分析、提案与确认

### 9.1 只分析

用户引用图片说“这张不高级”等同义表达时：

- Brain 查看真实图片。
- `decision = "propose"`。
- 展示简洁诊断、优化方向和方案。
- 保存 Pending Plan。
- 不创建节点，不调用图片 API。

### 9.2 自然确认

“按这个方案生成”“可以，就这么改”“那你做一版”等不同表达都再次交给 Brain，并连同 Pending Plan 输入。

- 没有新条件：执行 Pending Plan 的候选提示词。
- 有补充条件：Brain 修改方案并返回 `execute` 或新的 `propose`。
- 原目标或参考节点已不存在：自然澄清。

### 9.3 明确直接执行

“优化得更高级并生成四张”等已经包含执行授权的表达直接返回 `execute`，不得机械地再次确认。

## 10. 数量与设置协议

批次数量优先级：

1. 当前用户消息明确表达且由 Brain 理解出的 `requestedCount`。
2. 提交消息时 Agent 面板数量快照。
3. 默认 1。

约束：

- 最终 `batchCount` 为 1 至 8。
- `batchCount = N` 表示创建 N 个独立节点。
- 每个节点的 `multiplier` 固定为 `1x`，一次请求只返回一张。
- 模型、比例、分辨率、质量从提交时的设置快照逐节点映射。
- Brain 不得私自改变这些设置。
- 一个 Brain 调用可以返回共享提示词或多个变化提示词；禁止为 N 个节点追加 N 次 Brain 规划调用。

## 11. 引用、节点和 API 顺序

开始第一条图片请求之前必须全部满足：

1. N 个输出节点均已创建。
2. 每个节点均已写入最终提示词和设置。
3. 每个节点均保存有序 `referenceNodeIds`。
4. 所有参考边均已创建。
5. 整个结构提交已进入一次画布历史快照。

多参考图任务中，每个输出节点接收全部有序参考图。执行端不得依赖边的视觉位置推断顺序。

## 12. 布局

- 有参考图：输出批次位于所有参考图包围框右侧。
- 无参考图：输出批次位于当前视口中心附近的可用空白区。
- 1 张为单节点；2 张横排；3 至 4 张为两列；5 至 8 张最多四列并换行。
- 顺序为从左到右、从上到下。
- 使用现有节点尺寸和布局 helper，避免重叠。
- 不把布局实现写入 `WorkflowCanvas.tsx`。

## 13. 运行状态机

### 13.1 Turn

```text
thinking
  -> replied
  -> clarifying
  -> proposed
  -> compiling
  -> executing
  -> completed | partially_failed | failed | cancelled
```

### 13.2 Batch Item

```text
queued -> running -> succeeded | failed | cancelled
```

所有预创建节点都属于生成批次。第一个节点显示“正在生成”，其余节点显示“等待生成”；二者都属于用户可见的生成中状态。

只有全部 Batch Item 进入终态后，Agent 才解锁输入并结束本轮。

## 14. 串行、失败与停止

- 同一批次图片 API 并发数固定为 1。
- 单项失败后记录失败并继续下一项。
- 不自动重试。
- 不因 API 失败回滚已创建节点或成功结果。
- 只有画布原子提交在第一条请求前失败时，才不得启动批次。
- 停止操作终止当前可取消请求，把未执行项标记为 `cancelled`，保留节点并解锁 Agent 输入。
- 运行结果只输出简短汇总，不主动追问下一要求。

## 15. 谱系与重新生成

### 15.1 继续优化

```text
原始参考 A -> 结果 B -> 新结果 C
```

“更亮”“再高级一点”等明确指向 B 的表达以 B 为新参考。

### 15.2 完全放弃参考图结果

```text
原始参考 A -> 被拒绝结果 B
原始参考 A -> 新结果 C
```

Brain 使用 B 分析问题，但执行引用回到 B 保存的 `sourceReferenceNodeIds`，B 不进入新图片 API 参考数组。

### 15.3 完全放弃纯文字结果

```text
被拒绝结果 B    新结果 C
```

C 为独立节点，不连接 B；Brain 可以分析 B 与原需求的偏差后生成新提示词。

## 16. 持久化与恢复

需要持久化：

- 对话记录。
- Pending Plan。
- 有序引用 ID。
- 目标节点和来源谱系。
- 已结束 Batch 及其终态。
- 支持幂等的 `runId/batchId/batchItemId`。

关闭并重新打开后：

- 已完成对话和 Pending Plan 可继续使用。
- 已完成结果谱系可继续自然追问。
- 当前 provider 不具备可靠后台任务 ID 时，`queued/running` 项归一为“已中断”，不自动重试、不伪装继续后台生成。

## 17. UI 约束

- 复用现有 Agent 窗口，不重做 UI。
- 运行时锁定 Agent 输入。
- 原生 Agent 接入现有停止入口。
- 节点立即展示最终提示词、设置和生成状态。
- 普通聊天不展示工具卡和内部路由诊断。
- 完成时仅展示成功、失败和取消数量的简短汇总。
- 不移动面板、工具栏或核心画布交互位置。

## 18. Web / Tauri

- Brain Schema、上下文组装、Action Compiler、状态机和错误语义放在 `src/lib/workflow-agent/` 共享层。
- Web 继续通过 `/api/workflow-agent/run` 适配 reasoning runtime。
- Tauri 继续通过桌面 reasoning adapter 注入共享 Orchestrator。
- 平台层只允许保留请求传输、本地文件和媒体引用解析等真实平台差异。
- 用户可见行为、数量限制、fallback、错误语义和持久化语义必须等价。

## 19. 安全与幂等

- API key 继续留在服务端或 Tauri provider 层。
- 不把原始请求体、图片内部 URL、模型内部细节或隐私写进用户错误提示。
- `runId/batchItemId` 防止重复执行。
- 工具失败只降级工具，不污染正常回答路径。
- Brain 非法 JSON、虚构节点或不可用引用都必须保证画布零修改。

## 20. 分阶段落地

### Phase 0：规格和评测

白名单：

- `docs/workflow-agent-gpt-first-mvp.md`
- `scripts/workflow-agent-gpt-first-mvp-cases.json`
- `scripts/verify-workflow-agent-gpt-first-mvp.mjs`

不改变运行时。

### Phase 1：统一 Brain 协议与影子模式

主要归属：`src/lib/workflow-agent/`。建立 Brain Schema、上下文和 Planner；在旧链旁路记录结构化结果，不执行新动作。

### Phase 2：提案、确认与持久化

增加 Pending Plan、上下文优先级和谱系数据；接入自然分析和自然确认。单独验证项目存储和 Web/Tauri 序列化。

### Phase 3：Action Compiler 与 GPT-first 接管

图片任务由统一 Brain 决定，编译为现有 Patch/Tool Call。旧 Gateway/Router 暂时保留为兼容 fallback，不一次删除。

### Phase 4：独立批次节点与串行回填

拆分 `batchCount` 与单节点 `multiplier`；原子预创建节点和引用，串行执行现有图片 Executor。

### Phase 5：完整生命周期

接入停止、失败继续、轮次结束、Pending Plan/谱系恢复和重启中断归一。

### Phase 6：旧路由降级与双端验收

在评测通过后移除正常路径对显式关键词和旧路由的依赖，完成 Web/Tauri、Codex Agent 和画布回归。

每个 Phase 必须重新声明白名单、单独验证；不得自动进入下一 Phase。只有 Min 明确要求提交时才执行 Git 提交。

## 21. 验收矩阵

机器可读案例位于 `scripts/workflow-agent-gpt-first-mvp-cases.json`。最低覆盖：

- 普通聊天和提示词写作不碰画布。
- 纯文字 4 张生成 4 个独立节点。
- 新任务不受环境选中图片污染。
- 一至三张显式参考图顺序不变。
- 分析、提案、自然确认和直接授权。
- 继续优化、参考图分支重来、纯文字独立重来。
- 多候选目标澄清。
- 节点和连线先于 API。
- 串行、部分失败、无自动重试和停止。
- 全部终态后才结束轮次。
- Pending Plan、完成谱系和中断恢复。
- 非法 Brain 输出零画布修改。
- 工具失败不阻断普通 GPT。
- Web/Tauri 等价且 Codex Agent 不变。

## 22. 验证策略

每个 Phase：

```text
git diff --check
git status --short
npx.cmd tsc --noEmit              # 运行时代码变更时
npm.cmd run lint                  # 运行时代码变更时
```

Agent 与图片主链按阶段增加：

```text
node scripts/verify-workflow-agent-gpt-first-mvp.mjs
node scripts/verify-visual-route-e2e.mjs
node scripts/verify-visual-brief-agent.mjs
npm.cmd run verify:workflow-agent-run-client
npm.cmd run verify:tauri-workflow-agent-run
npm.cmd run verify:tauri-workflow-agent-run-smoke
npm.cmd run verify:tauri-workflow-agent-image-question-smoke
node scripts/verify-canvas-agent-chat-persistence.mjs
node scripts/verify-image-generation-command-executor.mjs
npm.cmd run verify:canvas-history
node scripts/verify-canvas-project-persistence.mjs
node scripts/verify-canvas-image-source-stability.mjs
```

最终验收追加：

```text
npm.cmd run build
npm.cmd run tauri:check
```

真实 UI 行为需要在 `/studio/workflow` 做浏览器自动化。没有可用真实生图 API 时，先用可控 mock 验证请求顺序和节点状态，再至少执行一次人工真实 API 冒烟。

## 23. Go / No-Go

进入下一 Phase 前必须满足：

- 当前 Phase 白名单内完成。
- 验证通过且结果真实汇报。
- 没有覆盖用户现有改动。
- 没有把功能写进 `WorkflowCanvas.tsx`。
- 普通 GPT fallback、Codex Agent 和旧生图路径仍保留。
- Min 明确确认继续下一 Phase。
