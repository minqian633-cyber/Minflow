# Minflow Canvas Architecture Guardrails

本文档记录 Minflow Canvas 的总体架构规划、阶段路线和改造护栏。它是后续画布改造的边界和验收依据，不代表 Phase 0 要创建新目录、移动文件、改运行逻辑或新增 Command scaffold。

## 一、当前真实状态判断

`src/components/workflow/WorkflowCanvas.tsx` 当前约 1 万行，聚合了画布状态、节点操作、保存、资产、历史、图片生成、裁剪、扩图、重绘、Agent、API 设置等职责。

这不是即时功能 bug，而是长期维护风险和扩展风险。当前已有画布功能可以继续使用，Phase 0 不改变运行行为。

当前明确不允许一次性重写 `WorkflowCanvas.tsx`。任何瘦身都必须按功能边界小步迁移，并保留现有稳定路径。

当前不建议直接新建 `src/features` 做大目录迁移。长期目标架构中的目录名和模块名是方向，不是本阶段的落地动作。

当前不建议先写空 Command Executor。没有真实业务路径验证的抽象容易变成摆设；最小协议应等第一条真实业务迁移时随用随建。

## 二、长期目标架构

Minflow Canvas 的长期方向是把 `WorkflowCanvas.tsx` 逐步收敛为 Canvas Shell，而不是继续作为所有业务逻辑的总控文件。

- Canvas Shell：只负责 ReactFlow、视口、选择、基础事件、面板组合。
- Canvas Operation / Command 边界：裁剪、扩图、重绘、生成等操作后续逐步进入统一执行边界。
- Image Operation Modules：`crop`、`outpaint`、`redraw`、`generation`、`layers` 分模块维护。
- Asset / Media Shared Layer：统一处理图片可读性、stable URL、asset-media、history-media。
- Agent Canvas Adapter：Agent 未来只输出 action/plan，不直接操作 ReactFlow/UI state。
- History：早期继续复用现有 `applyCanvasStateChange` / history 入口，不急着重写历史系统。

文档中的 Command / Operation 边界是规划术语。当前代码中未必已经存在完整实现，后续必须通过真实业务迁移逐步验证。

## 三、阶段路线

### Phase 0：文档护栏

- 只做文档护栏。
- 不改行为。
- 不新增 command scaffold。
- 不迁移代码。
- 不触碰 Agent。

### Phase 1：第一条真实迁移前建立最小协议

- 不先做空 executor。
- 等第一条真实业务迁移时建立最小 command / operation 协议。
- 第一条真实迁移候选是 Crop。
- 早期协议应该服务于当前真实路径，而不是反过来要求当前代码适配未来抽象。

### Phase 2：迁移 Crop

- 迁移 Crop。
- 原因：Crop 是本地 canvas 操作，不依赖 AI provider，风险最低。
- 迁移时仍复用现有 history / `applyCanvasStateChange` 入口，不重写 history。
- 用户体验、创建新节点、资源写入、history / undo / redo、错误提示必须保持不倒退。

### Phase 3：迁移 Outpaint

- Crop 稳定后再考虑 Outpaint。
- 不接入联网。
- 不改变现有 outpaint provider、mask、count、保存逻辑。
- 上传图 outpaint、stable source、asset / history 写入必须保持不倒退。

### Phase 4：迁移 Redraw

- 再考虑 Redraw。
- 保持 mask / pixel-lock / 原图不覆盖等现有行为。
- 失败提示不能被静默吞掉。
- 不影响 Crop、Outpaint、Generation 的旧路径。

### Phase 5：迁移 Image Generation

- 最后再考虑 Image Generation。
- 保持 `text_to_image`、`reference_image_generation`、`current_image_delta` 的现有边界。
- 文生图不能意外继承 selected/current 图片。
- reference image generation 不能混入 current image。
- current image delta 必须有 current image candidate。
- 生成结果继续写 asset / history。

### Phase 6：Agent Canvas Adapter

- Agent 迁移延后。
- Agent 不和早期画布瘦身混在一起。
- 未来 Agent 只输出 CanvasActionPlan，由画布执行层落地。
- Agent 不直接操作 ReactFlow 状态或 UI state。
- 普通问答、image_question、text_to_image、current_image_delta 等边界必须保持。

### Phase 7：图片分层

- 图片分层在基础边界稳定后再做。
- 图片分层必须是普通 ImageNode 的可选增强，而不是替代普通 ImageNode。
- 分层功能失败时，普通生成、裁剪、扩图、重绘不能坏。

## 四、图片分层原则

LayerStack 是 ImageNode 的增强能力。普通 ImageNode 必须继续稳定存在。

分层功能失败时，普通生成、裁剪、扩图、重绘不能坏。分层数据不可读、分层 UI 不可用、某个图层资源缺失，都只能降级该分层能力，不能阻断普通图片节点的基础查看、生成、裁剪、扩图、重绘和保存加载。

V1 只建议做：

- `layerStack`
- 添加 raster 图层
- 显示 / 隐藏图层
- 图层顺序
- 透明度
- 锁定
- 合并 / 导出为新 image node

V1 不做：

- 复杂 PSD 级能力
- AI 自动分层
- 复杂调整层
- 复杂混合模式
- 会替代普通 ImageNode 的数据模型

## 五、硬性规则

- 不大拆 `WorkflowCanvas.tsx`。
- 不把新图片业务继续直接塞进 `WorkflowCanvas.tsx`。
- 不为了未来架构先大规模搬目录。
- 不写没有真实业务路径验证的空抽象。
- 每次只迁移一个功能边界。
- 新能力失败时必须保留旧路径。
- 新开关 / 新工具关闭或失败时，只禁用该工具，不阻断原本可回答或可执行的旧功能。
- Agent 只输出 action / plan，不直接改 ReactFlow / UI state。
- 早期 command / operation 复用现有 `applyCanvasStateChange` / history，不急着重写 history。
- 图片相关 UI 验证必须使用可见可读的真实图片节点。
- 不使用空白、失败、历史不可读图片节点作为验证基准。

## 六、每阶段验收关注点

每个阶段都必须检查：

- 节点是否正确创建 / 更新。
- 边和引用是否正确。
- selection 是否正确。
- history / undo / redo 是否不倒退。
- asset-media / history-media 是否不倒退。
- 保存 / 加载是否不倒退。
- 原图不覆盖、不删除。
- 失败提示不能被静默吞掉。
- Agent 普通问答、image_question、text_to_image、current_image_delta 不被无关改动影响。

涉及图片相关操作时，还必须用可见可读的真实图片节点验证，不能只用空白、失败、历史不可读图片节点作为基准。

## 七、Phase 0 禁止范围

Phase 0 禁止修改：

- `src/components/workflow/WorkflowCanvas.tsx`
- `src/components/workflow/WorkflowNode.tsx`
- `src/lib/workflow-agent/*`
- `src/app/api/*`
- `package.json`
- `tsconfig`
- 任何运行时代码

Phase 0 不提交。只有在 Min 后续明确确认时，才可以提交相关文档改动。
