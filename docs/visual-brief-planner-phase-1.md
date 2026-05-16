# VisualBriefPlanner Phase 1 验收记录

## 已支持能力

- 用户在 Workflow Agent 中引用多张图片后，系统会在出图链路前先调用 VisualBriefPlanner。
- Planner 能识别第一阶段参考图角色：`product_reference`、`layout_reference`、`scene_reference`、`style_reference`、`position_marker_reference`、`edit_target`。
- Planner 输出结构化 `VisualBriefPlan`，并生成可直接用于图像生成的 `finalImagePrompt`。
- `finalImagePrompt` 会显式写入参考图分工、产品主体保护、其他参考图不复制产品外观等约束。
- 默认新建一个 image 节点，写入 `finalImagePrompt`，按用户可见顺序绑定 reference，然后调用现有 `run_image_generation`。
- 新 image 节点会保存 `node.data.visualBrief` metadata，包括原始用户消息、最终 prompt、参考图角色、保留项、变更项、负向约束、来源参考节点和创建时间。
- 当用户说“不要文字/不要标注”时，默认指不要额外文案、数字、尺寸线、说明文字、标注、箭头和水印；除非用户明确要求，否则保留产品自身 logo、品牌名、包装文字和原有图案。

## 数据流

1. 前端根据用户引用图片顺序构造 `visualBriefReferenceImages`。
2. 图片 URL 通过现有模型可读图片解析能力转换，禁止把 `blob:` 传给服务端 Planner。
3. `/api/workflow-agent/run` 接收用户消息、画布上下文和参考图信息。
4. `agent-orchestrator` 在符合条件时调用 `planVisualBrief`。
5. Planner 调用 GPT vision/reasoning，输出并校验 `VisualBriefPlan`。
6. Orchestrator 生成 patch：创建新 image 节点、写入 prompt 和 visualBrief metadata、按顺序创建 edge/reference。
7. 前端应用 patch 后调用现有 `run_image_generation`。
8. 生成结果回写到新 image 节点，并进入现有历史、资产和画布状态机制。

## 关键文件

- `src/lib/workflow-agent/visual-brief-types.ts`
- `src/lib/workflow-agent/visual-brief-schemas.ts`
- `src/lib/workflow-agent/visual-brief-planner.ts`
- `src/lib/workflow-agent/agent-orchestrator.ts`
- `src/lib/workflow-agent/agent-types.ts`
- `src/lib/workflow-agent/agent-schemas.ts`
- `src/components/workflow/agent/use-workflow-agent.ts`
- `src/components/workflow/agent/apply-agent-patches.ts`
- `src/components/workflow/workflow-types.ts`
- `scripts/verify-visual-brief-agent.mjs`

## 验收结果

- dry-run/mock 验收通过。
- 两条真实端到端出图验收通过：
  - 图1产品 + 图2摆放/角度，不改变图1产品造型。
  - 图1产品 + 图2排列，纯白底、无额外文字、无标注。
- 验证命令通过：
  - `node scripts/verify-visual-brief-agent.mjs`
  - `npx.cmd tsc --noEmit`
  - `npm.cmd run lint`
  - `npm.cmd run build`

## 已知限制

- Planner 的图像理解准确性仍依赖 GPT vision/reasoning 模型。
- 红圈、箭头和手绘位置标注当前只做 prompt 级约束，位置执行稳定性仍受图像模型影响。
- 用户反馈二次修正链路尚未实现。
- `replace selected node`、in-place edit、mask 局部编辑尚未实现。
- 第一阶段默认永远新建 image 节点。
