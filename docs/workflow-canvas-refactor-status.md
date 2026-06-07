# WorkflowCanvas Refactor Status

本文件记录当前 `WorkflowCanvas.tsx` 瘦身工作的进度。

核心方向：

> WorkflowCanvas 只做画布壳子，功能各回各家。

每次继续本工作流前，先读取：

1. `AGENTS.md`
2. `docs/workflow-canvas-refactor-plan.md`
3. `docs/workflow-canvas-refactor-status.md`

## Current State

当前 Phase：Phase 11J - Extract Canvas Shell UI Actions

当前状态：

- 已抽离低风险 UI 子组件。
- 已抽离 React Flow 画布舞台到 `CanvasStage.tsx`。
- 已抽离 snapshot / history commit 入口到 `canvas-snapshot-controller.ts`。
- 已抽离画布 blob object URL registry 到 `canvas-core/use-canvas-object-url-registry.ts`，包括 blob URL 记录和 unmount revoke cleanup。
- 已抽离 assets 面板列表状态、缓存、分页刷新到 `use-assets-panel.ts`。
- 已抽离 history 面板列表状态、缓存、分页刷新、zoom 和批量选择状态到 `use-history-panel.ts`。
- 已抽离 assets / history modal 打开时的刷新 effect 到 `canvas-panels/use-canvas-modal-refresh.ts`。
- 已抽离 workflow document legacy 读取、storage quota 判断、节点 asset hydration 到 `workflow-document-hydration.ts`。
- 已抽离 workflow document 创建入口到 `canvas-persistence/use-workflow-document-builder.ts`，包括工作流 ID / 名称、节点、连线、分组、资产引用、viewport 和 history 的 document 组装。
- 已抽离保存 / 加载 / server-local fallback / auto-save 到 `use-canvas-persistence.ts`。
- 已抽离画布键盘快捷键监听到 `use-canvas-shortcuts.ts`。
- 已抽离开发环境连线引用一致性 warning 到 `canvas-interactions/use-edge-reference-consistency-warning.ts`。
- 已抽离新增连线执行链路到 `use-edge-connections.ts`，包括 connect start/end refs、已有节点连接提交、上游引用同步和引用菜单打开入口。
- 已抽离分组拖拽执行链路到 `use-canvas-group-dragging.ts`，包括 group drag ref、pointer move/up/cancel 监听、组内节点位移和 history commit。
- 已抽离框选 / 选择拖拽执行链路到 `use-selection-drag.ts`，包括 selection drag ref、pointer capture、精确框选快照、selectionEnd / selectionChange 同步和 selection-only changes 抑制。
- 已抽离节点拖拽执行链路到 `use-node-dragging.ts`，包括普通拖拽 history commit、单节点 snap guides、Alt 拖拽复制预览和复制提交。
- 已抽离删除 / 修改连线执行链路到 `use-edge-mutations.ts`，包括 `onEdgesChange`、双击断开连线和移除选中节点上游引用。
- 已抽离裁剪图片外层 runner 到 `canvas-operations/use-image-crop-runner.ts`，包括源图稳定化、裁剪参数归一化、crop dry-run、executor 调用、canvas commit、notice 和媒体历史写入。
- 已抽离扩图图片外层 runner 到 `canvas-operations/use-image-outpaint-runner.ts`，包括源图稳定化、outpaint dry-run、executor 调用、canvas commit、notice 和媒体历史写入。
- 已抽离局部重绘图片外层 runner 到 `canvas-operations/use-image-redraw-runner.ts`，包括源图稳定化、redraw executor 调用、running/success/failure canvas patch、history、notice、selection 和 overlay 失败恢复。
- 已抽离图片生成外层 runner 到 `canvas-operations/use-image-generation-runner.ts`，包括空 prompt 诊断、abort controller、running/success/failure patch、history、notice 和 canvas commit。
- 已抽离 TopBar / ApiSettingsModal / API settings 本地草稿、读取、保存、测试连接状态到 `canvas-shell/CanvasTopBar.tsx`。
- 已抽离资产 / 历史 modal 具体动作到 `canvas-panels/use-asset-history-actions.ts`，包括使用资产、删除资产、上传资产、资产拖拽 payload、使用历史项、删除历史项、保存历史项到资产、批量删除 / 下载 / 保存。
- 已抽离资产创建弹窗统计 helper 到 `canvas-panels/asset-creation-dialog-helpers.ts`，包括候选数量、可添加数量、跳过数量和重复引用数量计算。
- 已抽离画布图片输入 helper 到 `canvas-interactions/canvas-image-input-helpers.ts`，包括图片文件判断、图片尺寸读取、稳定图片源上传、粘贴 URL 读取和 image artifact 构建。
- 已抽离画布图片输入 action hook 到 `canvas-interactions/use-canvas-image-input-actions.ts`，包括图片上传到节点、粘贴多图、图片文件拖放、隐藏图片 input ref、paste 指针位置和 paste 监听。
- 已抽离导入 JSON / 项目入口动作到 `canvas-persistence/use-canvas-project-actions.ts`，包括项目列表入口、新建项目、删除当前项目、JSON 导入、隐藏 JSON input ref 和导入 input change handler。
- 已抽离一键详情页工作流插入入口到 `canvas-operations/use-detail-page-workflow-actions.ts`，包括选中产品图判定、模板插入、引用同步、history commit、工作流命名和 notice。
- 已抽离 Codex sidecar 生成中图片占位节点入口到 `canvas-operations/use-codex-image-placeholder-actions.ts`，包括占位节点查找、结果节点避让定位、running 占位节点创建、可选源图连线和引用同步。
- 已抽离节点图片预览 / 下载 / 设为主图入口到 `canvas-operations/use-node-image-actions.ts`，包括节点图片事件监听、lightbox 打开、主图 artifact 切换、引用同步和节点图片保存请求。
- 已抽离生成图片结果落画布提交入口到 `canvas-operations/use-generated-image-result-commit.ts`，包括生成图尺寸读取、workflow asset 存储、image artifact 构建、节点 success patch、history / outputs 更新和下游 references 同步。
- 已抽离画布分组 / 布局 / 图片高亮入口到 `canvas-interactions/use-canvas-group-actions.ts`，包括分组创建、重命名、解组、选区布局、组内布局、空白分组命中判断和图片节点高亮切换。
- 已抽离 canvas group view state helper 到 `canvas-interactions/canvas-group-view-helpers.ts`，包括多选 bounds、group views、当前选中分组和选中分组 bounds 计算。
- 已抽离 active image edit context state helper 到 `image-edit-mode.ts`，包括 active edit mode ID 输入组装和 Provider context active state 映射。
- 已抽离 Visual Reverse 的上游图片输入收集 helper 到 `canvas-operations/visual-reverse-helpers.ts`，包括从 text node references 和上游 edges 收集图片 URL / artifactId。
- 已抽离 Visual Reverse 运行态 / 成功态 / 失败态 payload helper 到 `canvas-operations/visual-reverse-payload-helpers.ts`，包括 text artifact、node params、node history 和 outputs patch 构建。
- 已抽离 Visual Reverse runner 到 `canvas-operations/use-visual-reverse-runner.ts`，包括 `/api/ai/reason` 前端调用、模型图片 URL 解析、running/success/failure patch、notice 和错误抛出。
- 已抽离详情页生成辅助 helper 到 `canvas-operations/detail-page-generation-helpers.ts`，包括详情页屏幕节点判定、长图拼接节点判定、屏幕配置读取和长图拼接节点创建。
- 已抽离详情页单屏生成 / 长图拼接输入收集 helper 到 `canvas-operations/detail-page-generation-helpers.ts`，包括单屏引用图收集和长图拼接上游连线排序 / 图片 URL 收集。
- 已抽离模型参考图 / 像素锁定源图解析 helper 到 `canvas-operations/model-reference-image-helpers.ts`，包括 blob/data URL 转换、参考图压缩、模型输入 URL 解析、像素锁定源图读取和图片生成诊断日志。
- 已抽离画布节点吸附尺寸 helper 到 `canvas-core/canvas-node-snap-input.ts`，包括图片节点 fallback 尺寸、文本节点 fallback 尺寸和 measured size 优先级。
- 已抽离图片节点右键菜单入口到 `canvas-interactions/use-image-context-menu-actions.ts`，包括右键目标识别、菜单位置 clamp、菜单互斥清理和关闭入口。
- 已抽离节点运行结果 helper 到 `canvas-operations/workflow-node-result-helpers.ts`，包括节点 history/artifact upsert、outputs artifactIds 更新和稳定图片尺寸 fallback。
- 已抽离 Codex reference image helper 到 `canvas-operations/codex-reference-image-helpers.ts`，包括参考图 URL 类型判断和本地 workflow image asset 可读性判断。
- 已抽离 workflow run state helper 到 `canvas-operations/workflow-run-state-helpers.ts`，包括取消错误构建 / 判断、运行错误文案归一化、图片节点 resting status 计算和中断生成状态清理。
- 已抽离 canvas asset drag helper 到 `canvas-interactions/canvas-asset-drag-helpers.ts`，包括资产拖拽 MIME、拖拽类型判断和资产拖拽 payload 解析。
- 已抽离 workflow node param helper 到 `canvas-core/workflow-node-param-helpers.ts`，包括图片 prompt box 高度边界、prompt box 高度 clamp 和节点参数是否进入 history 的判断。
- 已抽离 Codex canvas image event helper 到 `canvas-operations/codex-canvas-image-event-helpers.ts`，包括 Codex sidecar 画布图片最终事件判定。
- 已抽离 canvas editable target helper 到 `canvas-interactions/canvas-editable-target-helpers.ts`，包括画布输入 / 拖拽链路的可编辑目标判定入口。
- 已抽离图片生成 request count helper 到 `canvas-operations/image-generation-request-helpers.ts`，包括 multiplier 字符串解析和 1-8 数量 clamp。
- 已抽离画布节点事件契约到 `canvas-operations/workflow-node-event-contracts.ts`，包括生成取消、节点 resize history、图片预览 / 下载 / 设主图、Redraw / Outpaint / Crop submit / exit 事件名和 submit detail 类型。
- 已抽离 Workflow 节点事件监听到 `canvas-operations/use-workflow-node-event-listeners.ts`，包括图片生成取消、节点 resize history、生成 controller cleanup、Redraw / Expand / Crop exit 和 submit 监听接线。
- 已抽离 React Flow 自定义连线渲染组件到 `canvas-shell/WorkflowConnectionEdge.tsx`，包括 bezier path、base edge、active / flow edge 渲染和 `workflowCanvasEdgeTypes`。
- 已抽离 Visual Reverse 默认提示词常量到 `canvas-operations/visual-reverse-helpers.ts`，提示词内容保持原样。
- 已抽离 React Flow 节点类型注册到 `canvas-shell/WorkflowNodeTypes.ts`，包括 `workflowNode` 到 `WorkflowNode` 的映射和 `workflowCanvasNodeTypes`。
- 已抽离画布默认节点 / 连线数组和布局默认常量到 `canvas-core/workflow-canvas-defaults.ts`，包括 `initialNodes`、`initialEdges`、`DEFAULT_CANVAS_ID`、`CANVAS_LAYOUT_GAP` 和 `CODEX_RESULT_NODE_GAP`。
- 已抽离画布视图样式 helper 到 `canvas-shell/canvas-view-constants.ts`，包括 minimap 节点颜色、grid dot 颜色、默认 viewport 和 styled edges 构建。
- 已抽离画布视图偏好 hook 到 `canvas-shell/use-canvas-view-preferences.ts`，包括 Ctrl/⌘ 滚轮缩放监听、edge flow / minimap / theme 本地存储、撤销快捷键标签和 styled edges 计算。
- 已抽离画布 Notice 状态和计时器 cleanup 到 `canvas-shell/use-canvas-notice.ts`，包括 `showNotice`、2600ms 自动隐藏和 unmount 清理。
- 已抽离画布 shell UI 动作 hook 到 `canvas-shell/use-canvas-shell-ui-actions.ts`，包括新增节点菜单打开、modal 切换/关闭和分组选择清理。
- 已抽离画布菜单清理动作 hook 到 `canvas-interactions/use-canvas-menu-actions.ts`，包括图片右键菜单 dismiss effect、菜单清理回调和引用菜单打开入口。
- 已抽离 redraw 结果节点定位 helper 到 `canvas-operations/redraw-result-position-helpers.ts`，包括 redraw 结果节点 gap 和发送图片到画布时的结果节点定位包装。
- 已抽离 workflow check helper 到 `canvas-operations/workflow-check-helpers.ts`，包括运行目标判定和 validation issues 到节点 warning / ready 状态的纯数组映射。
- 已抽离发送图片到画布 payload helper 到 `canvas-operations/send-image-to-canvas-helpers.ts`，包括可发送图片源读取和 image artifact / image params 构建。
- 已抽离插入媒体图片节点 payload helper 到 `canvas-operations/insert-media-node-helpers.ts`，包括 MediaInsertPayload 到 image node data / params 的纯映射。
- 已抽离发送图片到画布 / 插入媒体图片节点 actions 到 `canvas-operations/use-canvas-image-insert-actions.ts`，包括图片源稳定化接线、新 image 节点创建、history commit、selection、notice 和视口居中。
- 已抽离 Codex sidecar 生成图结果导入 actions 到 `canvas-operations/use-codex-generated-image-insert-actions.ts`，包括 `/api/codex-sidecar/image` 前端加载、稳定图片源 fallback、placeholder 替换、可选源图连线、historyService 写入、history commit、selection、notice 和视口居中。
- 已抽离 Codex sidecar 生成图落画布 payload helper 到 `canvas-operations/codex-generated-image-payload-helpers.ts`，包括 image artifact、node data、image params 和 run history payload 构建。
- 已抽离 Codex API 出图结果落画布 payload helper 到 `canvas-operations/codex-api-image-payload-helpers.ts`，包括单张 generated result / artifact 和 placeholder success node payload 构建。
- 已抽离 Codex API 出图 runner 到 `canvas-operations/use-codex-api-image-generation-runner.ts`，包括 `/api/ai/image` 前端请求、参考图解析、结果图片稳定化、workflow asset fallback、placeholder success patch、historyService 写入、history commit、selection、notice、失败恢复和视口居中。
- 已抽离资产创建弹窗状态和动作到 `canvas-panels/use-canvas-asset-creation-dialog.ts`，包括候选节点收集、历史 fallback、重复引用过滤、blob/data URL 写入准备、资产写入、history commit、assets 面板刷新、保存中关闭 guard 和统计计算。
- 已抽离图片编辑模式入口状态和动作到 `canvas-operations/use-image-edit-mode-actions.ts`，包括 Redraw / Expand / Crop active id 状态、启动入口、源图校验提示、selection/menu/modal 清理、Provider value 组装和选区变化自动退出。
- 已抽离 workflow check 动作到 `canvas-operations/use-workflow-check-actions.ts`，包括运行目标判定、现有生图 / Visual Reverse runner 调用、`validateWorkflow`、节点 warning / ready 映射和 notice。
- 已抽离画布图片聚焦动作到 `canvas-interactions/use-canvas-image-focus-actions.ts`，包括图片节点居中聚焦和 Agent 图片附件到画布节点的匹配 / 选择 / 聚焦入口。
- 已抽离画布空白点击动作到 `canvas-interactions/use-pane-click-actions.ts`，包括 skip pane click、编辑态选择保留、双击新增菜单、Agent 图片引用清理、redraw mode 清理和 modal/menu/context-menu 清理入口。
- 已抽离画布 drag/drop wrapper 到 `canvas-interactions/use-canvas-drop-actions.ts`，包括资产 drag over、资产 drop payload 转媒体插入 payload、资产使用记录、资产列表刷新和图片文件 drop fallback。
- 已抽离画布 selection state action 到 `canvas-state/use-canvas-selection-actions.ts`，包括 selection ref、selected node/edge ids、focused node id、selected group 清理和 node/edge selected 标记同步。
- 已抽离新增节点动作到 `canvas-operations/use-add-node-actions.ts`，包括默认落点、详情页长图拼接节点创建、普通节点创建、可选引用连线、上游引用同步、history commit 和新增菜单关闭。
- 已抽离节点参数动作到 `canvas-operations/use-node-param-actions.ts`，包括选中节点参数更新、节点配置 history 判断、图片 prompt box 高度 clamp 和 prompt box 高度快照更新。
- 已抽离详情页单屏生成 / 长图拼接 running / failure node payload helper 到 `canvas-operations/detail-page-result-payload-helpers.ts`。
- `WorkflowCanvas.tsx` 仍保留画布业务动作；document 创建入口已迁入 `useWorkflowDocumentBuilder`。
- `WorkflowCanvas.tsx` 不再直接持有资产 drag/drop wrapper，只保留 `useCanvasDropActions` 接线；资产 / 历史 modal 动作仍归 `useCanvasAssetHistoryActions`。
- `WorkflowCanvas.tsx` 不再直接持有 `useRouter`、项目 create/delete/read/save、导入 JSON normalization 或节点 asset hydration 的实现细节。
- `WorkflowCanvas.tsx` 不再直接调用 `buildWorkflowDocument` 或持有 workflow document 组装细节，只保留 `useWorkflowDocumentBuilder` 接线和 viewport 读取入口。
- `WorkflowCanvas.tsx` 不再直接持有 `createOneClickDetailPageWorkflowTemplate`、`getPrimarySelectedImageNode` 或 `syncNodeReferencesWithEdges` 的一键详情页插入实现细节。
- `WorkflowCanvas.tsx` 不再直接持有 Codex sidecar 生成中占位节点创建、占位节点 ID 读取或结果节点避让定位的纯前端实现细节。
- `WorkflowCanvas.tsx` 不再直接持有节点图片预览、节点图片下载或设为主图的前端事件处理实现细节。
- `WorkflowCanvas.tsx` 不再直接持有详情页单屏生成 / 长图拼接共用的生成图片结果 success commit 实现细节。
- `WorkflowCanvas.tsx` 不再直接持有 canvas group / layout / highlight 的纯前端实现细节，只保留 group action hook 接线和 bounds helper 调用。
- `WorkflowCanvas.tsx` 不再直接持有 canvas group view state 计算细节，只保留 group view helper 导入和 `useMemo` 接线。
- `WorkflowCanvas.tsx` 不再直接持有 active image edit context active state 映射细节，只保留 image edit helper 导入和 `WorkflowRedrawProvider` value 接线。
- `WorkflowCanvas.tsx` 不再直接持有 Redraw / Expand / Crop 编辑模式入口状态、启动函数、缺少源图提示或选区变化自动退出实现细节，只保留 `useImageEditModeActions` 接线和 active id 使用点。
- `WorkflowCanvas.tsx` 不再直接持有 Visual Reverse 上游图片引用收集、默认提示词、`/api/ai/reason` 前端调用或 warning / running / success / failure node payload 构建，只保留 `useVisualReverseRunner` 接线。
- `WorkflowCanvas.tsx` 不再直接持有详情页屏幕配置读取、详情页单屏生成 / 长图拼接输入收集、running / failure node payload 构建或详情页生成 / 拼接 fetch 主流程；这些细节已迁入详情页 operation runner。
- `WorkflowCanvas.tsx` 不再直接持有模型参考图压缩、blob/data URL 转换、像素锁定源图读取或图片生成诊断日志实现细节；API 出图请求主流程仍留在原处，Visual Reverse 和详情页生成 / 拼接请求主流程已迁入专属 runner hook。
- `WorkflowCanvas.tsx` 不再直接持有节点吸附尺寸计算细节，只保留 `getWorkflowNodeSnapInput` 调用点。
- `WorkflowCanvas.tsx` 不再直接持有图片节点右键菜单打开 / 关闭动作实现细节，只保留 image context menu hook 接线和菜单 JSX。
- `WorkflowCanvas.tsx` 不再直接持有节点运行结果 helper 实现细节，只保留 helper 导入、调用点和传给既有 runner 的参数。
- `WorkflowCanvas.tsx` 不再直接持有 Codex reference image helper 实现细节，只保留 helper 导入和调用点；Codex sidecar 生成图结果导入请求主链路已迁入专属 hook。
- `WorkflowCanvas.tsx` 不再直接持有 workflow run state helper 实现细节，只保留 helper 导入、调用点和传给既有 runner 的参数。
- `WorkflowCanvas.tsx` 不再直接持有资产拖拽 MIME / payload 解析实现细节，只保留 helper 导入和调用点；资产面板 hook 接口暂不变。
- `WorkflowCanvas.tsx` 不再直接持有资产创建弹窗状态、打开 / 关闭 / 确认动作、写入前 source 解析或统计计算细节，只保留 `useCanvasAssetCreationDialog` 接线和 Dialog JSX。
- `WorkflowCanvas.tsx` 不再直接持有节点参数 history 判断和图片 prompt box 高度 clamp 实现细节，只保留 helper 导入和调用点。
- `WorkflowCanvas.tsx` 不再直接持有 Codex sidecar 画布图片最终事件判定实现细节；`/api/codex-sidecar/image` fetch 主流程已迁入 Codex 生成图插入 hook。
- `WorkflowCanvas.tsx` 不再直接持有 editable event target wrapper，只保留 helper 导入和传给图片输入 action hook 的调用点。
- `WorkflowCanvas.tsx` 不再直接持有图片生成请求数量计算 helper；Codex API 出图的 `/api/ai/image` 请求主流程已迁入专属 runner hook。
- `WorkflowCanvas.tsx` 不再直接持有画布节点事件名、Redraw / Outpaint / Crop submit detail 类型或节点图片编辑事件监听处理逻辑，只保留 `useWorkflowNodeEventListeners` 接线。
- `WorkflowNode.tsx` 和 `use-node-image-actions.ts` 不再重复定义节点图片事件名，统一从共享事件契约导入。
- `WorkflowCanvas.tsx` 不再直接持有 React Flow 自定义连线 SVG 渲染组件，只保留 `workflowCanvasEdgeTypes` 导入和 React Flow prop 接线。
- `WorkflowCanvas.tsx` 不再直接持有 Visual Reverse 默认提示词常量或 `/api/ai/reason` 请求前使用点。
- `WorkflowCanvas.tsx` 不再直接持有 React Flow 节点类型注册，只保留 `workflowCanvasNodeTypes` 导入和 React Flow prop 接线。
- `WorkflowCanvas.tsx` 不再直接持有画布默认节点 / 连线数组和布局默认常量，只保留 defaults 导入和既有使用点。
- `WorkflowCanvas.tsx` 不再直接持有 minimap 节点颜色、grid dot 颜色、styled edges 构建、Ctrl/⌘ 滚轮缩放监听或 edge flow / minimap / theme 本地存储逻辑，只保留 `useCanvasViewPreferences` 接线和 `DEFAULT_CANVAS_VIEWPORT` 常量导入。
- `WorkflowCanvas.tsx` 不再直接持有 assets / history modal refresh effects、development-only edge reference consistency warning effect 或 blob object URL registry / revoke cleanup，只保留对应 hook 接线。
- `WorkflowCanvas.tsx` 不再直接导入 `redraw-command-executor` 或持有 redraw 结果节点定位包装，只保留 redraw result position helper 导入和调用点。
- `WorkflowCanvas.tsx` 不再直接持有 workflow check 运行目标判定、`validateWorkflow`、validation issues 到节点状态高亮的数组映射、runner 调用 warning 包装或 notice 文案，只保留 `useWorkflowCheckActions` 接线和 `onRunCheck` 使用点。
- `WorkflowCanvas.tsx` 不再直接持有图片节点聚焦居中、Agent 图片附件 nodeId / placeholderId / artifactId / imageUrl 匹配或找不到图片 notice 文案，只保留 `useCanvasImageFocusActions` 接线和调用点。
- `WorkflowCanvas.tsx` 不再直接持有资产 drag over、资产 drop payload 转换、asset 使用记录、资产列表刷新或图片文件 drop fallback 分流，只保留 `useCanvasDropActions` 接线。
- `WorkflowCanvas.tsx` 不再直接持有新增节点创建、引用节点创建、引用连线创建或 `"新增节点"` history commit 实现细节，只保留 `useAddNodeActions` 接线和菜单调用点。
- `WorkflowCanvas.tsx` 不再直接持有选中节点参数更新、图片 prompt box 高度 clamp 或 `"修改节点配置"` history 判断实现细节，只保留 `useNodeParamActions` 接线和 PromptPanelAnchor 调用点。
- `WorkflowCanvas.tsx` 不再直接持有发送图片到画布或插入媒体图片节点的 action 实现细节，只保留 `useCanvasImageInsertActions` 接线。
- `WorkflowCanvas.tsx` 不再直接持有 Codex sidecar 生成图落画布时的图片加载、稳定化、asset fallback、artifact / node data / image params / run history payload 构建、historyService 写入、edge、history commit、selection、notice 和视口居中，只保留 `useCodexGeneratedImageInsertActions` 接线。
- `WorkflowCanvas.tsx` 不再直接持有 Codex API 出图的 `/api/ai/image` 请求、参考图解析、图片稳定化、asset fallback、generated result / artifact、placeholder success node payload、historyService 写入、history commit、selection、notice、失败恢复或视口居中，只保留 `useCodexApiImageGenerationRunner` 接线。
- `WorkflowCanvas.tsx` 不再直接导入或调用 crop executor / crop dry-run，只保留 `useImageCropRunner` hook 接线和裁剪 submit 事件调用。
- `WorkflowCanvas.tsx` 不再直接导入或调用 outpaint executor / outpaint dry-run，只保留 `useImageOutpaintRunner` hook 接线和扩图 submit 事件调用。
- `WorkflowCanvas.tsx` 不再直接导入或调用 redraw executor，只保留 `useImageRedrawRunner` hook 接线和重绘 submit 事件调用。
- `WorkflowCanvas.tsx` 不再直接导入或调用 image generation executor，只保留 `useImageGenerationRunner` hook 接线和生图入口调用。
- Phase 8 closeout 已完成；`WorkflowCanvas.tsx` 已明显变薄并移除四类图片操作 runner，但仍不是完全纯壳子。
- 未修改画布行为。
- 未修改 crop / expand / redraw / generation executor 语义。
- 未修改 history / undo / redo。
- 未修改 selection / overlay / notice 行为；裁剪、扩图、重绘和生图成功、媒体历史、错误提示语义保持等价。
- 不触碰 Agent / provider / API route。

当前基线：

- `src/components/workflow/WorkflowCanvas.tsx` 当前约 1520 行（以 Node 换行统计为准）。
- `src/components/workflow/WorkflowNode.tsx` 当前约 1059 行（以 Node 换行统计为准）。
- `src/components/workflow/canvas-shell/CanvasTopBar.tsx` 当前约 997 行。
- `src/components/workflow/canvas-shell/CanvasStage.tsx` 当前约 206 行。
- `src/components/workflow/canvas-shell/WorkflowConnectionEdge.tsx` 当前约 64 行。
- `src/components/workflow/canvas-shell/WorkflowNodeTypes.ts` 当前约 6 行。
- `src/components/workflow/canvas-shell/canvas-view-constants.ts` 当前约 61 行。
- `src/components/workflow/canvas-shell/use-canvas-view-preferences.ts` 当前约 148 行。
- `src/components/workflow/canvas-core/canvas-snapshot-controller.ts` 当前约 73 行。
- `src/components/workflow/canvas-core/canvas-node-snap-input.ts` 当前约 86 行。
- `src/components/workflow/canvas-core/workflow-canvas-defaults.ts` 当前约 7 行。
- `src/components/workflow/canvas-core/workflow-node-param-helpers.ts` 当前约 14 行。
- `src/components/workflow/canvas-core/use-canvas-object-url-registry.ts` 当前约 23 行。
- `src/components/workflow/canvas-state/use-canvas-selection-actions.ts` 当前约 82 行。
- `src/components/workflow/canvas-panels/asset-creation-dialog-helpers.ts` 当前约 29 行。
- `src/components/workflow/canvas-panels/use-canvas-asset-creation-dialog.ts` 当前约 271 行。
- `src/components/workflow/canvas-panels/use-asset-history-actions.ts` 当前约 241 行。
- `src/components/workflow/canvas-panels/use-assets-panel.ts` 当前约 164 行。
- `src/components/workflow/canvas-panels/use-history-panel.ts` 当前约 237 行。
- `src/components/workflow/canvas-panels/use-canvas-modal-refresh.ts` 当前约 20 行。
- `src/components/workflow/canvas-persistence/workflow-document-hydration.ts` 当前约 136 行。
- `src/components/workflow/canvas-persistence/use-workflow-document-builder.ts` 当前约 49 行。
- `src/components/workflow/canvas-persistence/use-canvas-persistence.ts` 当前约 327 行。
- `src/components/workflow/canvas-persistence/use-canvas-project-actions.ts` 当前约 192 行。
- `src/components/workflow/canvas-interactions/use-canvas-shortcuts.ts` 当前约 148 行。
- `src/components/workflow/canvas-interactions/use-edge-connections.ts` 当前约 146 行。
- `src/components/workflow/canvas-interactions/canvas-asset-drag-helpers.ts` 当前约 21 行。
- `src/components/workflow/canvas-interactions/canvas-editable-target-helpers.ts` 当前约 6 行。
- `src/components/workflow/canvas-interactions/canvas-group-view-helpers.ts` 当前约 41 行。
- `src/components/workflow/canvas-interactions/use-image-context-menu-actions.ts` 当前约 80 行。
- `src/components/workflow/canvas-interactions/use-canvas-image-focus-actions.ts` 当前约 81 行。
- `src/components/workflow/canvas-interactions/use-pane-click-actions.ts` 当前约 102 行。
- `src/components/workflow/canvas-interactions/use-canvas-drop-actions.ts` 当前约 89 行。
- `src/components/workflow/canvas-interactions/use-canvas-group-actions.ts` 当前约 316 行。
- `src/components/workflow/canvas-interactions/use-canvas-group-dragging.ts` 当前约 133 行。
- `src/components/workflow/canvas-interactions/use-selection-drag.ts` 当前约 391 行。
- `src/components/workflow/canvas-interactions/use-node-dragging.ts` 当前约 434 行。
- `src/components/workflow/canvas-interactions/use-edge-mutations.ts` 当前约 150 行。
- `src/components/workflow/canvas-interactions/use-edge-reference-consistency-warning.ts` 当前约 35 行。
- `src/components/workflow/canvas-interactions/canvas-image-input-helpers.ts` 当前约 201 行。
- `src/components/workflow/canvas-interactions/use-canvas-image-input-actions.ts` 当前约 428 行。
- `src/components/workflow/canvas-operations/use-image-crop-runner.ts` 当前约 243 行。
- `src/components/workflow/canvas-operations/use-image-outpaint-runner.ts` 当前约 238 行。
- `src/components/workflow/canvas-operations/use-image-redraw-runner.ts` 当前约 405 行（以 Node 换行统计为准）。
- `src/components/workflow/canvas-operations/use-image-edit-mode-actions.ts` 当前约 157 行。
- `src/components/workflow/canvas-operations/use-add-node-actions.ts` 当前约 106 行。
- `src/components/workflow/canvas-operations/use-node-param-actions.ts` 当前约 102 行。
- `src/components/workflow/canvas-operations/use-image-generation-runner.ts` 当前约 476 行（以 Node 换行统计为准）。
- `src/components/workflow/canvas-operations/image-generation-request-helpers.ts` 当前约 6 行。
- `src/components/workflow/canvas-operations/workflow-node-event-contracts.ts` 当前约 73 行。
- `src/components/workflow/canvas-operations/use-workflow-node-event-listeners.ts` 当前约 283 行。
- `src/components/workflow/canvas-operations/use-detail-page-workflow-actions.ts` 当前约 106 行。
- `src/components/workflow/canvas-operations/use-codex-image-placeholder-actions.ts` 当前约 247 行。
- `src/components/workflow/canvas-operations/use-node-image-actions.ts` 当前约 240 行。
- `src/components/workflow/canvas-operations/use-generated-image-result-commit.ts` 当前约 158 行。
- `src/components/workflow/canvas-operations/visual-reverse-helpers.ts` 当前约 72 行。
- `src/components/workflow/canvas-operations/visual-reverse-payload-helpers.ts` 当前约 146 行。
- `src/components/workflow/canvas-operations/use-visual-reverse-runner.ts` 当前约 176 行。
- `src/components/workflow/canvas-operations/codex-canvas-image-event-helpers.ts` 当前约 9 行。
- `src/components/workflow/canvas-operations/detail-page-generation-helpers.ts` 当前约 157 行。
- `src/components/workflow/canvas-operations/detail-page-result-payload-helpers.ts` 当前约 129 行。
- `src/components/workflow/canvas-operations/use-detail-page-generation-runner.ts` 当前约 304 行。
- `src/components/workflow/canvas-operations/model-reference-image-helpers.ts` 当前约 214 行。
- `src/components/workflow/canvas-operations/workflow-node-result-helpers.ts` 当前约 31 行。
- `src/components/workflow/canvas-operations/codex-reference-image-helpers.ts` 当前约 18 行。
- `src/components/workflow/canvas-operations/workflow-run-state-helpers.ts` 当前约 62 行。
- `src/components/workflow/canvas-operations/send-image-to-canvas-helpers.ts` 当前约 84 行。
- `src/components/workflow/canvas-operations/insert-media-node-helpers.ts` 当前约 31 行。
- `src/components/workflow/canvas-operations/use-canvas-image-insert-actions.ts` 当前约 196 行。
- `src/components/workflow/canvas-operations/use-codex-api-image-generation-runner.ts` 当前约 393 行。
- `src/components/workflow/canvas-operations/use-codex-generated-image-insert-actions.ts` 当前约 308 行。
- `src/components/workflow/canvas-operations/codex-generated-image-payload-helpers.ts` 当前约 124 行。
- `src/components/workflow/canvas-operations/codex-api-image-payload-helpers.ts` 当前约 151 行。
- `src/components/workflow/canvas-operations/workflow-check-helpers.ts` 当前约 36 行。
- `src/components/workflow/canvas-operations/use-workflow-check-actions.ts` 当前约 55 行。
- 已有 `crop/`、`expand/`、`redraw/`、`generation/` executor / operation 初步拆分。
- `WorkflowCanvas.tsx` 仍承担 shell 和部分画布业务动作入口；TopBar / API settings UI 状态、assets / history 具体动作、assets / history 列表面板状态、asset creation dialog actions / stats、image edit mode actions、workflow check actions、image focus actions、pane click actions、selection state action、hydration helpers、persistence 主链路、project/import actions、一键详情页插入入口、Codex sidecar 生成中占位节点入口、Codex sidecar 生成图结果导入 actions、Codex API 出图 runner、节点图片预览 / 下载 / 设为主图入口、生成图片结果落画布提交入口、canvas group / layout / highlight 入口、canvas group view state、详情页生成辅助 helper、模型参考图解析 helper、节点吸附尺寸 helper、节点参数 helper、画布默认值、画布视图样式 helper、画布视图偏好 hook、modal refresh hook、object URL registry、开发环境连线引用 warning、图片节点右键菜单入口、节点运行结果 helper、Codex reference image helper、Codex canvas image event helper、workflow run state helper、canvas asset drag helper、canvas editable target helper、image generation request helper、workflow node event contracts、workflow node event listeners、workflow connection edge renderer、workflow node types、keyboard shortcuts、新增连线链路、删除 / 修改连线链路、分组拖拽链路、框选 / 选择拖拽链路、节点拖拽链路、图片上传 / 粘贴 / 图片文件拖放链路、Crop runner、Outpaint runner、Redraw runner、Image Generation runner、Detail Page runner 和 Visual Reverse runner 已不再堆在壳子内。

## Current Phase Whitelist

Phase 11G 允许修改：

- `docs/workflow-canvas-refactor-status.md`
- `src/components/workflow/WorkflowCanvas.tsx`
- `src/components/workflow/canvas-panels/use-canvas-modal-refresh.ts`
- `src/components/workflow/canvas-interactions/use-edge-reference-consistency-warning.ts`
- `src/components/workflow/canvas-core/use-canvas-object-url-registry.ts`

Phase 11G 禁止修改：

- `src/app/api/**`
- `src/lib/**` 运行时代码
- `src/components/workflow/**` 除白名单外运行时代码
- `.minflow-data`
- `.env*`
- Agent 文件
- API route
- provider / model mapping / request payload semantics
- `asset-history-service.ts` 默认行为
- crop / expand / redraw / generation executor 语义
- Crop / Outpaint / Redraw / Image Generation runner 主逻辑
- `/api/workflow/node-image-download` route / payload / 保存语义
- `/api/generate-screen`、`/api/workflow/long-image-stitch` route / payload / 请求语义
- `/api/ai/image` route / payload / 保存语义
- `/api/ai/reason` route / payload / 保存语义
- Codex API 出图请求字段 / 响应处理语义、`/api/codex-sidecar/**` route / payload / 返回语义
- history / undo / redo 语义
- selection / overlay / notice 行为
- project document schema
- Codex sidecar、详情页生成 / 拼接 API 业务流程

## Current Phase Acceptance

Phase 11G 完成标准：

- 新增 `canvas-panels/use-canvas-modal-refresh.ts`，承载 assets / history modal 打开时的刷新 effect。
- 新增 `canvas-interactions/use-edge-reference-consistency-warning.ts`，承载 development-only edge reference consistency warning。
- 新增 `canvas-core/use-canvas-object-url-registry.ts`，承载 blob URL track / revoke cleanup。
- `WorkflowCanvas.tsx` 不再直接持有 modal refresh effects、edge reference validation signature ref / warning effect 或 asset object URL ref / revoke cleanup。
- assets / history modal 打开时仍分别调用 `refreshAssets()` / `refreshHistory()`。
- development-only validation signature、warning 文案和去重行为保持不变。
- blob URL 记录条件、返回原 URL 和 unmount 时 `URL.revokeObjectURL` cleanup 保持不变。
- 不修改 crop / expand / redraw / generation executor 语义。
- 不修改任何 API route，不改 provider / model mapping / request payload semantics。
- 不改变 `setNodes`、history、selection、overlay、notice 行为语义。
- 不修改 history / undo / redo、selection、overlay、notice 行为。
- 不修改 Agent 文件 / provider / API route。
- Phase 11G 验证通过。

## Next Phase

下一 Phase：Phase 11H - Reassess Remaining Canvas Shell Actions（已获继续授权，除非触发停止条件）

目标：

- 继续从 closeout 记录的剩余大块中按小 Phase 拆分。
- 继续审计 `WorkflowCanvas.tsx` 剩余约 1520 行，优先找仍然成块的非 Agent / 非 provider / 非 API route 的 canvas action 或纯 helper。
- 不触碰 Agent / provider / API。

下一轮候选方向：

- 优先重新评估剩余 `WorkflowCanvas.tsx` 壳子动作，先区分“可打包的小纯 helper”和“必须单独 phase 的高耦合 action”。
- canvas shell maintenance hooks、canvas view preferences、workflow node event listeners、workflow document builder、canvas drop、node param、add node、pane click 和 selection state action 已单独抽离；下一轮继续从剩余 shell 动作中找可拆边界。
- 如果下一块牵到 API payload、history commit、selection、notice 或 overlay，继续按高风险单独 phase 处理，并做浏览器烟测。
- 若候选链路牵到 fetch / API、asset upload/storage、history commit、selection 或 notice，则只拆纯对象构建，其他行为留在 `WorkflowCanvas.tsx`。
- 若候选 helper 牵到 API/provider/fetch、history 语义或 selection / overlay / notice 行为，立即停止并缩小范围。

Phase 11G 当前验证命令：

```bash
git diff --check
npx.cmd tsc --noEmit
npm.cmd run lint
npm.cmd run build
npm.cmd run verify:canvas-history
node scripts/verify-canvas-project-persistence.mjs
node scripts/verify-canvas-image-source-stability.mjs
node scripts/verify-workflow-canvas-executor-boundaries.mjs
node scripts/verify-workflow-canvas-closeout-audit.mjs
Browser DOM smoke: open `/canvas/project/codex-phase7d-smoke`, confirm `.react-flow` and `.react-flow__pane` render, console error = 0
```

## Phase Log

### Phase 0 - Baseline And Guardrails

状态：complete

本阶段只创建文档，不改运行时代码。

完成结果：

- 新增 `docs/workflow-canvas-refactor-plan.md`。
- 新增 `docs/workflow-canvas-refactor-status.md`。
- 未修改运行时代码。
- 未修改 `WorkflowCanvas.tsx`。
- `git diff --check` 已通过。
- `git status --short` 仅显示本阶段两个新增文档。

下一步：

- Min 确认后进入 Phase 1。
- Phase 1 只抽离低风险 UI 子组件。

### Phase 1 - Extract Presentational UI

状态：complete

完成结果：

- 抽离 `CanvasControls`、`CanvasSnapGuides`、`CanvasLayoutMenuButton`、`CanvasFloatingToolbar`、`CanvasMultiSelectToolbar`、`CanvasGroupFrame`、`CanvasGroupToolbar` 到 `src/components/workflow/canvas-shell/CanvasToolbarComponents.tsx`。
- 抽离 `EmptyState` 到 `src/components/workflow/canvas-shell/EmptyState.tsx`。
- 抽离 `PromptPanelAnchor` 到 `src/components/workflow/canvas-shell/PromptPanelAnchor.tsx`。
- 抽离 `ImageNodeContextMenu` 到 `src/components/workflow/canvas-shell/ImageNodeContextMenu.tsx`。
- 抽离 `AddCanvasAssetsDialog` 及其公开类型到 `src/components/workflow/canvas-panels/AddCanvasAssetsDialog.tsx`。
- 抽离 zoom / theme / focus 常量到 `src/components/workflow/canvas-shell/canvas-view-constants.ts`。
- `WorkflowCanvas.tsx` 从约 9928 行降到约 9165 行（以 Node 换行统计为准）。
- 未移动 `TopBar` / API settings 区块；该区块包含服务端保存和本地草稿状态，不作为 Phase 1 第一刀处理。

验证结果：

- `git diff --check` 通过。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `node scripts/verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts/verify-workflow-canvas-executor-boundaries.mjs` 通过。

下一步：

- 进入 Phase 2 - Extract Canvas Shell。

### Phase 2 - Extract Canvas Shell

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-shell/CanvasStage.tsx`。
- `CanvasStage` 独立承载 React Flow stage、group frame、group toolbar、multi-select toolbar、snap guides、background 和 minimap。
- `WorkflowCanvas.tsx` 保留状态入口、事件来源、history / notice / overlay / persistence 调度，不把执行链路迁入 stage。
- `WorkflowCanvas.tsx` 从约 9165 行降到约 9128 行。
- `CanvasStage.tsx` 当前约 206 行。
- 未修改 operation / executor。
- 未修改 history / undo / redo。
- 未修改 selection / drag 行为。
- 未触碰 Agent / provider / API。

验证结果：

- `git diff --check` 通过。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `node scripts/verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts/verify-workflow-canvas-executor-boundaries.mjs` 通过。
- `http://127.0.0.1:3020/studio/workflow` HTTP 200，包含 Next app marker。

下一步：

- 等 Min 确认后进入 Phase 3 - Extract Canvas State And History Boundary。

### Phase 3 - Extract Canvas State And History Boundary

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-core/canvas-snapshot-controller.ts`。
- 将 snapshot 创建入口收拢到 `createCanvasSnapshotFromState`。
- 将 snapshot 应用前的 clone、groups 清理、asset refs 清理收拢到 `prepareCanvasSnapshotForApply`。
- 将 history commit action 收拢到 `commitCanvasSnapshotHistory`。
- 将删除节点后的 groups / asset refs 清理调用改为走 controller 入口。
- `WorkflowCanvas.tsx` 从约 9128 行降到约 9124 行。
- `canvas-snapshot-controller.ts` 当前约 73 行。
- 未修改 operation / executor。
- 未修改 history / undo / redo 语义。
- 未修改 selection / drag 行为。
- 未触碰 Agent / provider / API。

验证结果：

- `git diff --check` 通过。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts/verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts/verify-workflow-canvas-executor-boundaries.mjs` 通过。
- `http://127.0.0.1:3020/studio/workflow` HTTP 200，包含 Next app marker。

额外复核：

- `node scripts/verify-canvas-groups.mjs` 已在后续验证脚本维护中更新扫描范围，现在同时检查 `WorkflowCanvas.tsx`、`CanvasStage.tsx` 和 `CanvasToolbarComponents.tsx`，当前通过。

下一步：

- 已进入 Phase 4 - Extract Assets And History Panels。

### Phase 4 - Extract Assets And History Panels

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-panels/asset-history-panel-constants.ts`。
- 新增 `src/components/workflow/canvas-panels/use-assets-panel.ts`，承载资产面板 items / category / query / loading / error / hasMore / list cache / refresh。
- 新增 `src/components/workflow/canvas-panels/use-history-panel.ts`，承载历史面板 items / counts / media type / zoom / sort / batch mode / selected ids / loading / error / hasMore / list cache / refresh。
- `WorkflowCanvas.tsx` 改为消费 `assetState` / `historyState`，并通过 `clearAssetListCache` / `clearHistoryListCache` 触发缓存失效。
- 使用资产、删除资产、上传资产、历史项使用、保存到资产、批量删除 / 下载 / 保存等业务动作仍保留在 `WorkflowCanvas.tsx`，本阶段不迁移执行语义。
- `WorkflowCanvas.tsx` 从约 9124 行降到约 8866 行。
- 未修改 `asset-history-service.ts` 默认行为。
- 未修改 API route、asset / history 返回结构。
- 未修改 operation / executor。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API。

验证结果：

- `git diff --check` 通过。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `node scripts/verify-canvas-assets.mjs` 通过。
- `node scripts/verify-canvas-project-persistence.mjs` 通过。

额外复核：

- `http://127.0.0.1:3020/studio/workflow` HTTP 200，包含 Next app marker。
- 内置浏览器打开已有项目后 `.react-flow` 存在。
- 内置浏览器打开资产弹窗，`workflow-assets-modal` 可见。
- 内置浏览器打开历史弹窗，`workflow-history-modal` 可见。

下一步：

- 等 Min 确认后进入 Phase 5 - Extract Persistence And Hydration。

### Guardrail Maintenance - Image Source Stability Verifier

状态：complete

完成结果：

- 更新 `scripts/verify-canvas-image-source-stability.mjs`，让验证脚本跟随当前 executor 边界。
- 验证脚本现在确认 `runImageExpand` 在调用 `executeOutpaintCommand` 前稳定图片来源。
- 验证脚本现在确认 outpaint executor 持有 `/api/ai/outpaint` 请求。
- 验证脚本现在确认 `runImageCrop` 在调用 `executeCropCommand` 前稳定图片来源。
- 验证脚本现在确认 crop executor 持有 `exportImageCropToBlob`。
- 该维护已单独提交：`29235ab test: update image source stability verifier`。

验证结果：

- `node scripts\verify-canvas-image-source-stability.mjs` 通过。

### Phase 5A - Extract Workflow Document Hydration

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-persistence/workflow-document-hydration.ts`。
- 抽离 `readLegacyWorkflowDocument`，继续兼容旧 `localStorage` workflow document。
- 抽离 `isWorkflowStorageQuotaError`，保持本地存储 quota 错误判断不变。
- 抽离 `hydrateWorkflowNodeAssets`，继续负责从 workflow asset storage 恢复 image node、references、artifacts 的稳定 object URL。
- `WorkflowCanvas.tsx` 改为导入 hydration helpers，不再直接维护这段资产恢复细节。
- 保存 / 加载主流程、server/local fallback 顺序、auto-save effect、persistence signature 仍保留在 `WorkflowCanvas.tsx`，避免本小步越界。
- `WorkflowCanvas.tsx` 从约 8866 行降到约 8738 行。
- `workflow-document-hydration.ts` 当前约 136 行。
- 未修改 project document schema。
- 未修改 API route。
- 未修改 operation / executor。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API。

验证结果：

- `git diff --check` 通过。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。

下一步：

- 等 Min 确认后进入 Phase 5B - Extract Persistence Save/Load Hook。
- Phase 5B 可以继续抽离保存 / 加载 / fallback / auto-save；如果验证脚本仍扫描 `WorkflowCanvas.tsx` 内部实现标记，需要先明确同步更新 `scripts/verify-canvas-project-persistence.mjs` 的 guardrail。

### Phase 5B - Extract Persistence Save/Load Hook

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-persistence/use-canvas-persistence.ts`。
- 将 `createWorkflowDocumentPersistenceSnapshot` / `getWorkflowDocumentPersistenceSignature` 从 `WorkflowCanvas.tsx` 移入 persistence hook。
- 将 `persistProjectDocumentToServer` 从 `WorkflowCanvas.tsx` 移入 persistence hook。
- 将 `saveWorkflow` 从 `WorkflowCanvas.tsx` 移入 persistence hook。
- 将项目恢复 effect、server/local fallback、local fallback server backfill 和 auto-save effect 移入 persistence hook。
- `WorkflowCanvas.tsx` 改为消费 `lastSavedAt`、`setLastSavedAt`、`saveWorkflow`、`persistProjectDocumentToServer`。
- `WorkflowCanvas.tsx` 仍保留 `createDocument`，因为它依赖当前 React Flow viewport、nodes、edges、groups、asset refs 和 canvas history。
- `WorkflowCanvas.tsx` 仍保留导入 JSON 的显式保存动作，避免把导入语义和 persistence 主链路混在同一步里继续扩大范围。
- 更新 `scripts/verify-canvas-project-persistence.mjs`，让 guardrail 同时检查 `WorkflowCanvas.tsx` 和 `use-canvas-persistence.ts`。
- `WorkflowCanvas.tsx` 从约 8738 行降到约 8554 行。
- `use-canvas-persistence.ts` 当前约 327 行。
- 未修改 project document schema。
- 未修改 API route。
- 未修改 operation / executor。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API。

验证结果：

- `git diff --check` 通过。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。

下一步：

- 等 Min 确认后进入 Phase 6 - Extract Canvas Interactions。
- Phase 6 风险高于 Phase 5，需要优先保护 selection、drag、edge reference、group movement 和 undo / redo 行为。

### Phase 6A - Extract Canvas Shortcuts

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-interactions/use-canvas-shortcuts.ts`。
- 将全局 `keydown` effect 从 `WorkflowCanvas.tsx` 移入 `useCanvasShortcuts`。
- undo / redo 快捷键仍通过 `getCanvasHistoryKeyboardIntent`，并保持 editable target 不触发画布历史。
- 图片节点聚焦快捷键仍按原顺序读取 selection、清理浮层菜单、调用 `focusImageNodeOnCanvas`。
- Delete / Backspace 删除节点或连线时，仍同步移除边引用、清理 text node reference 状态、清理 groups / asset refs，并通过 `applyCanvasStateChange` 写入 history。
- `WorkflowCanvas.tsx` 只保留两个 UI 清理回调，并把 snapshot、selection、nodes refs 和动作入口传给 hook。
- `WorkflowCanvas.tsx` 从约 8554 行降到约 8494 行。
- `use-canvas-shortcuts.ts` 当前约 148 行。
- 未迁移节点拖拽、框选、连线、分组移动主逻辑。
- 未修改 operation / executor。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API。

验证结果：

- `git diff --check` 通过。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-groups.mjs` 通过。
- `node scripts\verify-node-snapping.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。

下一步：

- 等 Min 确认后进入 Phase 6B。
- Phase 6B 继续只选一个交互链路拆分，不一次性动拖拽、框选、连线和分组移动全部逻辑。

### Phase 6B - Extract Edge Connections

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-interactions/use-edge-connections.ts`。
- 将 `connectExistingNodes`、`onConnect`、`onConnectStart`、`onConnectEnd` 从 `WorkflowCanvas.tsx` 移入 `useEdgeConnections`。
- 将 connect start ref 和 successful connection pair ref 从 `WorkflowCanvas.tsx` 移入 hook。
- 新增连线仍通过 `ensureReferenceForEdge` 同步上游引用，并通过 `applyCanvasStateChange` 写入 history。
- 拖到已有节点时仍设置 `skipNextPaneClickRef`，拖到空白区域时仍打开引用菜单。
- `WorkflowCanvas.tsx` 只保留菜单清理、引用菜单打开、snapshot/history/notice 等入口参数。
- `WorkflowCanvas.tsx` 从约 8494 行降到约 8416 行。
- `use-edge-connections.ts` 当前约 146 行。
- 未迁移节点拖拽、框选、删除/修改连线、分组移动主逻辑。
- 未修改 operation / executor。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API。

验证结果：

- `git diff --check` 通过。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-groups.mjs` 通过。
- `node scripts\verify-node-snapping.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- Playwright 临时项目冒烟通过：页面 `.react-flow` / `.react-flow__pane` 渲染正常；自动创建两个文本节点并拖拽 handle 后生成 1 条边；console/page error 为空；临时项目已清理。

下一步：

- 等 Min 确认后进入 Phase 6C。
- Phase 6C 继续只选一个交互链路拆分，优先从节点拖拽、框选、分组移动中选择最小闭环。

### Phase 6C - Extract Group Dragging

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-interactions/use-canvas-group-dragging.ts`。
- 将 `GroupDragContext`、`groupDragRef` 和 `startCanvasGroupDrag` 从 `WorkflowCanvas.tsx` 移入 `useCanvasGroupDragging`。
- 分组拖拽仍在拖动开始时选中分组、设置 `skipNextPaneClickRef` 并清理 add/reference/image context 菜单。
- 分组移动仍按 viewport zoom 折算位移，同步更新 `nodesRef` / `setNodes`。
- 分组拖拽松手时仍只在实际移动后写入 `commitCanvasHistory("移动分组", before, after)`。
- 未移动时仍恢复拖拽前节点快照，不写入 history。
- 更新 `scripts/verify-canvas-groups.mjs`，让 guardrail 跟随新的分组拖拽 hook 扫描 history commit 和 pane click skip。
- `WorkflowCanvas.tsx` 从约 8416 行降到约 8338 行。
- `use-canvas-group-dragging.ts` 当前约 133 行。
- 未迁移节点拖拽、框选、删除/修改连线主逻辑。
- 未修改 operation / executor。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API。

验证结果：

- `git diff --check` 通过。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-groups.mjs` 通过。
- `node scripts\verify-node-snapping.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- Playwright 临时项目分组拖拽冒烟通过：预置两节点分组，拖动分组后两个节点同步移动 `180/120`；`Ctrl+Z` 后节点回到原位；console/page error 为空；临时项目已清理。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260605-175519`，保留最近两个保存点。

下一步：

- 已进入 Phase 6D 并完成框选 / 选择拖拽链路拆分。

### Phase 6D - Extract Selection Drag

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-interactions/use-selection-drag.ts`。
- 将 `SelectionDragContext`、selection drag active state、selection drag ref、skip selection-change timer 和精确框选快照计算从 `WorkflowCanvas.tsx` 移入 `useSelectionDrag`。
- 将 `handleSelectionPointerDownCapture` / `Move` / `Up` / `Cancel`、`onSelectionEnd`、`onSelectionChange` 和 `onWorkflowNodesChange` 从 `WorkflowCanvas.tsx` 移入 hook。
- 框选期间 nodes / edges selection-only changes 仍通过 `shouldIgnoreSelectionOnlyChanges` 抑制，`WorkflowCanvas.tsx` 的 `onEdgesChange` 只消费这个判断入口。
- Ctrl + drag 框选仍按 React Flow selection 语义工作，`onSelectionEnd` 仍通过 `applyCanvasSelectionState` 写回 selection，不进入 history。
- active image edit 的空 selection 恢复逻辑保留在 hook 内。
- `WorkflowCanvas.tsx` 从约 8338 行降到约 8044 行。
- `use-selection-drag.ts` 当前约 391 行。
- 未迁移节点拖拽、删除/修改连线主逻辑。
- 未修改 operation / executor。
- 未修改 history / undo / redo、overlay、notice 行为。
- 未触碰 Agent / provider / API。

验证结果：

- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-groups.mjs` 通过。
- `node scripts\verify-node-snapping.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- Playwright 临时 server 项目框选冒烟通过：预置两个文本节点，Ctrl + drag 框选后两个节点均 selected；`selectionDragActive` 回到空；console/page/resource error 为空；临时项目已清理。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260605-183030`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 6E。
- Phase 6E 继续只选一个交互链路拆分，建议从节点拖拽开始，但需要继续小步处理 snap、Alt duplicate 和 history。

### Phase 6E - Extract Node Dragging

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-interactions/use-node-dragging.ts`。
- 将 `AltDragDuplicateSnapshot`、`NodeSnapDragContext`、普通拖拽 snapshot ref、snap drag ref 和 Alt 拖拽复制 ref 从 `WorkflowCanvas.tsx` 移入 `useNodeDragging`。
- 将 `onNodeDragStart` / `onNodeDrag` / `onNodeDragStop` 从 `WorkflowCanvas.tsx` 移入 hook。
- 普通拖拽仍在拖动开始时记录拖拽前快照，拖拽结束后通过 `commitCanvasHistory("移动节点", before, after)` 写入 history。
- 单节点拖拽仍通过 `calculateNodeSnap` / `createNodeSnapTargets` 计算吸附，并由 hook 维护 `snapGuides`。
- 多节点普通拖拽仍不启用 snap guides。
- Alt 拖拽复制仍保留预览节点 / 预览边、移动不足阈值恢复快照、实际移动后写入 `"复制节点"` / `"复制多个节点"` 的语义。
- `WorkflowCanvas.tsx` 只保留 `useNodeDragging` 参数和 React Flow handler 接线。
- `WorkflowCanvas.tsx` 从约 8044 行降到约 7723 行。
- `use-node-dragging.ts` 当前约 434 行。
- 未迁移删除/修改连线主逻辑。
- 未修改 operation / executor。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API。

验证结果：

- `git diff --check` 通过。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-groups.mjs` 通过。
- `node scripts\verify-node-snapping.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- Playwright 临时 server 项目节点拖拽冒烟通过：预置两个文本节点，拖动一个节点后位置改变；`Ctrl+Z` 后节点回到原位；Alt 拖拽复制产生新节点；撤销后复制节点被移除；console/page/resource error 为空；临时项目已清理。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260605-185635`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 6F。
- Phase 6F 建议继续只选一个交互链路拆分，优先从删除/修改连线和上游引用同步中拆最小 hook。

### Phase 6F - Extract Edge Mutation Hook

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-interactions/use-edge-mutations.ts`。
- 将 `onEdgesChange`、`deleteEdgeById`、`removeSelectedNodeReference` 和 `onEdgeDoubleClick` 从 `WorkflowCanvas.tsx` 移入 `useEdgeMutations`。
- React Flow edge select-only changes 仍只更新 `edgesRef` / `setEdges`，不写入 history。
- 删除 / 修改连线仍通过 `applyCanvasStateChange` 写入 `"删除连线"` / `"修改连线"`。
- 删除连线仍通过 `removeReferenceForEdge` 同步清理目标节点上游引用。
- 从选中节点移除上游引用仍通过 `syncTextModeWithReferences` 同步 text mode，并写入 `"移除上游引用"`。
- 双击连线仍阻止默认事件、断开对应连线并显示 `"已断开连线。"` notice。
- `WorkflowCanvas.tsx` 只保留 `useEdgeMutations` 参数和 React Flow handler 接线。
- `WorkflowCanvas.tsx` 从约 7723 行降到约 7631 行。
- `use-edge-mutations.ts` 当前约 150 行。
- 未迁移新增连线主逻辑。
- 未修改 operation / executor。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API。

验证结果：

- `git diff --check` 通过。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-groups.mjs` 通过。
- `node scripts\verify-node-snapping.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- Playwright 临时 server 项目连线 mutation 冒烟通过：预置一条 image -> text 连线和 text 引用，双击连线后边被删除且 text 引用清空；`Ctrl+Z` 后边和引用恢复；console/page/resource error 为空；临时项目已清理。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260605-191323`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 7。
- Phase 7 建议开始拆图片操作外层 runner，但这一阶段风险更高，必须继续小步处理并重点守住 executor 边界、history、notice、selection 和 overlay。

### Phase 7A - Extract Image Crop Runner

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-operations/use-image-crop-runner.ts`。
- 将 `runImageCrop` 从 `WorkflowCanvas.tsx` 移入 `useImageCropRunner`。
- 裁剪外层 runner 仍按原顺序执行源图稳定化、裁剪像素范围归一化、`planCropCommandDryRun` 和 `executeCropCommand`。
- 裁剪成功仍通过 `applyCanvasStateChange("裁剪图片", operation.afterSnapshot, generationBeforeSnapshot)` 写入画布历史。
- 裁剪成功 notice 仍使用 executor 返回的 `operation.noticeMessage`。
- 裁剪媒体历史仍通过 `historyService.createHistoryItem(operation.historyItemPayload)` 写入，失败仍显示 `createHistoryWriteFailureNotice("crop")`。
- `WorkflowCanvas.tsx` 不再直接导入 `executeCropCommand` / `planCropCommandDryRun`。
- `WorkflowCanvas.tsx` 只保留 `useImageCropRunner` 参数和 crop submit event 对 `runImageCrop` 的调用。
- 更新裁剪、重绘、图片生成和全局 closeout 相关 guardrail 脚本，让验证边界跟随新的 crop runner 文件。
- `WorkflowCanvas.tsx` 从约 7631 行降到约 7471 行。
- `use-image-crop-runner.ts` 当前约 243 行。
- 未迁移 Redraw / Outpaint / Image Generation runner。
- 未修改 crop / expand / redraw / generation executor 语义。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API。

验证结果：

- `git diff --check` 通过。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-crop-command-executor.mjs` 通过。
- `node scripts\verify-crop-command-dry-run.mjs` 通过。
- `node scripts\verify-canvas-crop.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-outpaint-command-executor.mjs` 通过。
- `node scripts\verify-outpaint-command-dry-run.mjs` 通过。
- `node scripts\verify-redraw-command-executor.mjs` 通过。
- `node scripts\verify-redraw-command-dry-run.mjs` 通过。
- `node scripts\verify-redraw-closeout-audit.mjs` 通过。
- `node scripts\verify-image-generation-command-executor.mjs` 通过。
- `node scripts\verify-image-generation-command-dry-run.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- Playwright 临时项目页面冒烟通过：`/canvas/project/codex-phase7a-smoke` 渲染 `.react-flow` 和 `.react-flow__pane`，console/page error 为空。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260605-192615`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 7B。
- Phase 7B 建议继续只选一个图片操作 runner，优先拆 `runImageExpand` / Outpaint；不要同时迁移 Redraw 和 Image Generation。

### Phase 7B - Extract Image Outpaint Runner

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-operations/use-image-outpaint-runner.ts`。
- 将 `runImageExpand` 从 `WorkflowCanvas.tsx` 移入 `useImageOutpaintRunner`。
- 扩图外层 runner 仍按原顺序执行源图稳定化、原图尺寸校验、扩图范围校验、`planOutpaintCommandDryRun` 和 `executeOutpaintCommand`。
- 扩图运行中 notice 仍显示 `"扩图生成中，正在创建统一目标画布和合并 mask。"`。
- 扩图成功仍通过 `applyCanvasStateChange(operation.historyLabel, operation.afterSnapshot, generationBeforeSnapshot)` 写入画布历史。
- 扩图成功 notice 仍使用 executor 返回的 `operation.noticeMessage`。
- 扩图媒体历史仍逐条通过 `historyService.createHistoryItem(historyItem.payload)` 写入，失败仍只显示一次 `createHistoryWriteFailureNotice("outpaint")`。
- `WorkflowCanvas.tsx` 不再直接导入 `executeOutpaintCommand` / `planOutpaintCommandDryRun`。
- `WorkflowCanvas.tsx` 只保留 `useImageOutpaintRunner` 参数和 expand submit event 对 `runImageExpand` 的调用。
- 更新 Outpaint、图片源稳定性和全局 closeout 相关 guardrail 脚本，让验证边界跟随新的 outpaint runner 文件。
- `WorkflowCanvas.tsx` 从约 7471 行降到约 6689 行。
- `use-image-outpaint-runner.ts` 当前约 238 行。
- 未迁移 Redraw / Image Generation runner。
- 未修改 crop / expand / redraw / generation executor 语义。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API。

验证结果：

- `git diff --check` 通过。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-crop-command-executor.mjs` 通过。
- `node scripts\verify-crop-command-dry-run.mjs` 通过。
- `node scripts\verify-canvas-crop.mjs` 通过。
- `node scripts\verify-outpaint-command-executor.mjs` 通过。
- `node scripts\verify-outpaint-command-dry-run.mjs` 通过。
- `node scripts\verify-canvas-outpaint.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-redraw-command-executor.mjs` 通过。
- `node scripts\verify-redraw-command-dry-run.mjs` 通过。
- `node scripts\verify-redraw-closeout-audit.mjs` 通过。
- `node scripts\verify-image-generation-command-executor.mjs` 通过。
- `node scripts\verify-image-generation-command-dry-run.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- 浏览器冒烟通过：`/canvas/project/codex-phase7b-smoke` 渲染 `.react-flow` 和 `.react-flow__pane`，console error 为空。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260605-195321`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 7C。
- Phase 7C 建议继续只选一个图片操作 runner，优先拆 `runImageRedraw` / Redraw；不要同时迁移 Image Generation。

### Phase 7C - Extract Image Redraw Runner

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-operations/use-image-redraw-runner.ts`。
- 将 `runImageRedraw` 从 `WorkflowCanvas.tsx` 移入 `useImageRedrawRunner`。
- 局部重绘外层 runner 仍按原顺序执行源图稳定化、mask 尺寸校验、`buildRedrawCommandRunOptions`、`buildRedrawCommandRunningOperation`、`buildRedrawCommandRequestParams` 和 `executeRedrawCommand`。
- 局部重绘 running 状态仍先接出结果节点和重绘边，并保持 selection / overlay 失败恢复逻辑。
- 局部重绘 running / success / failure 媒体历史仍通过 `historyService` 写入或更新。
- 局部重绘成功仍通过 `applyCanvasStateChange(successOperation.historyLabel, successOperation.afterSnapshot, generationBeforeSnapshot)` 写入画布历史。
- 局部重绘失败仍通过 `buildRedrawCommandFailureHistoryPatch` 和 `buildRedrawCommandFailurePatch` 更新历史和结果节点，并显示原错误 notice。
- `WorkflowCanvas.tsx` 不再直接导入或调用 `executeRedrawCommand` / redraw 外层 executor 细节。
- `WorkflowCanvas.tsx` 只保留 `useImageRedrawRunner` 参数和 redraw submit event 对 `runImageRedraw` 的调用。
- 更新 Redraw、图片源稳定性、图片重绘、图片重绘 composite 和全局 closeout 相关 guardrail 脚本，让验证边界跟随新的 redraw runner 文件。
- 本阶段重新使用 Node 换行统计复核行数；`WorkflowCanvas.tsx` 从约 7297 行降到约 7047 行。
- `use-image-redraw-runner.ts` 当前约 405 行。
- 未迁移 Image Generation runner。
- 未修改 crop / expand / redraw / generation executor 语义。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API。

验证结果：

- `git diff --check` 通过。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-crop-command-executor.mjs` 通过。
- `node scripts\verify-crop-command-dry-run.mjs` 通过。
- `node scripts\verify-canvas-crop.mjs` 通过。
- `node scripts\verify-outpaint-command-executor.mjs` 通过。
- `node scripts\verify-outpaint-command-dry-run.mjs` 通过。
- `node scripts\verify-canvas-outpaint.mjs` 通过。
- `node scripts\verify-redraw-command-executor.mjs` 通过。
- `node scripts\verify-redraw-command-dry-run.mjs` 通过。
- `node scripts\verify-redraw-closeout-audit.mjs` 通过。
- `node scripts\verify-image-redraw.mjs` 通过。
- `node scripts\verify-image-redraw-composite.mjs` 通过。
- `node scripts\verify-image-generation-command-executor.mjs` 通过。
- `node scripts\verify-image-generation-command-dry-run.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- 浏览器冒烟通过：`/canvas/project/codex-phase7c-smoke` 渲染 `.react-flow` 和 `.react-flow__pane`，console/page error 为空。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260605-200938`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 7D。
- Phase 7D 建议继续只选一个图片操作 runner，优先拆 `runImageGeneration` / Image Generation；不要同时迁移其他画布业务动作。

### Phase 7D - Extract Image Generation Runner

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-operations/use-image-generation-runner.ts`。
- 将 `runImageGeneration` 从 `WorkflowCanvas.tsx` 移入 `useImageGenerationRunner`。
- 图片生成外层 runner 仍按原顺序执行详情页单屏生成 / 长图拼接早期分支、上游 prompt / 图片上下文收集、空 prompt warning patch、abort controller 注册、running patch、running history、request params、executor 调用、success history、success operation、failure history 和 failure patch。
- 图片生成成功仍通过 `applyCanvasStateChange(operation.historyLabel, operation.afterSnapshot, operation.beforeSnapshot)` 写入画布历史。
- 图片生成失败或取消仍通过 `buildImageGenerationCommandFailureHistoryPatch` 和 `buildImageGenerationCommandFailureStatePatch` 更新历史和目标节点，并清理对应 abort controller。
- `WorkflowCanvas.tsx` 不再直接导入或调用 `executeImageGenerationCommand` / image generation command executor 细节。
- `WorkflowCanvas.tsx` 只保留 `useImageGenerationRunner` 参数、生图入口对 `runImageGeneration` 的调用，以及取消事件共享的 `imageGenerationControllersRef`。
- 更新 Image Generation、dry-run、WorkflowCanvas executor boundary 和 closeout 相关 guardrail 脚本，让验证边界跟随新的 image generation runner 文件。
- `WorkflowCanvas.tsx` 从约 7047 行降到约 6750 行。
- `use-image-generation-runner.ts` 当前约 476 行。
- 未修改 crop / expand / redraw / generation executor 语义。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API。

验证结果：

- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-crop-command-executor.mjs` 通过。
- `node scripts\verify-crop-command-dry-run.mjs` 通过。
- `node scripts\verify-canvas-crop.mjs` 通过。
- `node scripts\verify-outpaint-command-executor.mjs` 通过。
- `node scripts\verify-outpaint-command-dry-run.mjs` 通过。
- `node scripts\verify-canvas-outpaint.mjs` 通过。
- `node scripts\verify-redraw-command-executor.mjs` 通过。
- `node scripts\verify-redraw-command-dry-run.mjs` 通过。
- `node scripts\verify-redraw-closeout-audit.mjs` 通过。
- `node scripts\verify-image-redraw.mjs` 通过。
- `node scripts\verify-image-redraw-composite.mjs` 通过。
- `node scripts\verify-image-generation-command-executor.mjs` 通过。
- `node scripts\verify-image-generation-command-dry-run.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- 浏览器冒烟通过：`/canvas/project/codex-phase7d-smoke` 二次加载后 `.react-flow` 和 `.react-flow__pane` 存在，console error 为 0，项目 GET 为 200；未触发真实图片生成 / API。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260605-203831`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 8 - Closeout。
- Phase 8 建议先做收尾审计，不急着继续迁移业务动作；重点确认 `WorkflowCanvas.tsx` 是否已经达到 shell 目标，并汇总每个目录职责、最终行数和 Phase commit。

### Phase 8 - Closeout

状态：complete

Closeout 结论：

- `WorkflowCanvas.tsx` 当前约 6750 行，已经从 Phase 1 前约 9928 行明显下降。
- `WorkflowCanvas.tsx` 已不再直接承载 assets/history 面板列表状态、项目保存主链路、主要 canvas 交互 hooks、Crop / Outpaint / Redraw / Image Generation 外层 runner。
- `WorkflowCanvas.tsx` 已不再直接导入或调用 crop / outpaint / redraw / image generation command executor。
- 当前结果符合“功能各回各家”的阶段性目标，但还没有达到长期目标里的完全纯 shell。
- 不建议把本轮 closeout 说成“WorkflowCanvas 已经只剩壳子”；更准确的状态是：核心图片操作 runner 和多条高风险交互链路已拆出，剩余业务入口仍需下一轮小步拆分。

最终行数：

- `src/components/workflow/WorkflowCanvas.tsx`：约 6750 行。
- `src/components/workflow/canvas-shell/*`：6 个文件，约 876 行。
- `src/components/workflow/canvas-core/*`：1 个文件，约 72 行。
- `src/components/workflow/canvas-panels/*`：4 个文件，约 537 行。
- `src/components/workflow/canvas-persistence/*`：2 个文件，约 463 行。
- `src/components/workflow/canvas-interactions/*`：6 个文件，约 1402 行。
- `src/components/workflow/canvas-operations/*`：4 个文件，约 1380 行。
- `src/components/workflow/crop/*`：10 个文件，约 2191 行。
- `src/components/workflow/expand/*`：5 个文件，约 1624 行。
- `src/components/workflow/redraw/*`：8 个文件，约 2817 行。
- `src/components/workflow/generation/*`：3 个文件，约 1797 行。

拆分目录职责：

- `canvas-shell/`：React Flow stage、工具栏、空状态、图片节点菜单、画布显示常量等 UI shell。
- `canvas-core/`：画布 snapshot 创建、应用前准备、history commit 边界。
- `canvas-panels/`：资产 / 历史面板列表状态、缓存、分页、筛选和对话框。
- `canvas-persistence/`：workflow document hydration、保存 / 加载 / fallback / auto-save。
- `canvas-interactions/`：快捷键、新增连线、分组拖拽、框选、节点拖拽、删除 / 修改连线。
- `canvas-operations/`：Crop、Outpaint、Redraw、Image Generation 的外层 runner hook。
- `crop/`、`expand/`、`redraw/`、`generation/`：对应操作的 executor / operation / dry-run / builder 边界。

本轮 Phase commit：

- Phase 0：`2a5dff7 docs: add workflow canvas refactor plan`
- Phase 1：`00e639c refactor: extract workflow canvas ui components`
- Phase 2：`48a92a2 refactor: extract workflow canvas stage`
- Phase 3：`1cd1692 refactor: extract canvas snapshot controller`
- Guardrail maintenance：`5da0cd1 test: update canvas group verifier`
- Phase 4：`347ebfc refactor: extract canvas asset history panels`
- Phase 5A：`b9c3f98 refactor: extract workflow document hydration`
- Phase 5B：`f2b98dd refactor: extract canvas persistence hook`
- Phase 6A：`d9ec544 refactor: extract canvas shortcuts hook`
- Phase 6B：`270415f refactor: extract edge connection hook`
- Phase 6C：`1c25ba7 refactor: extract canvas group dragging hook`
- Phase 6D：`c1d344d refactor: extract canvas selection drag hook`
- Phase 6E：`423332a refactor: extract node dragging hook`
- Phase 6F：`e386587 refactor: extract edge mutation hook`
- Phase 7A：`0de1291 refactor: extract image crop runner`
- Phase 7B：`8f5c2bb refactor: extract image outpaint runner`
- Phase 7C：`e4474b1 refactor: extract image redraw runner`
- Phase 7D：`f4887d0 refactor: extract image generation runner`

Phase 8 验证结果：

- `git diff --check` 通过。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过；第一次 244 秒工具超时，第二次使用更长超时通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- `node scripts\verify-canvas-assets.mjs` 通过。
- `node scripts\verify-canvas-groups.mjs` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。

仍需下一轮检查 / 拆分的地方：

- `TopBar` / `ApiSettingsModal` 仍在 `WorkflowCanvas.tsx` 内，且包含 API settings 本地草稿、服务端保存、测试连接等状态。
- 资产和历史的具体动作仍在 `WorkflowCanvas.tsx` 内，包括使用资产、删除资产、上传资产、使用历史项、删除历史项、保存历史项到资产、批量删除 / 下载 / 保存。
- 图片上传、粘贴、拖放、导入 JSON、项目入口动作仍在 `WorkflowCanvas.tsx` 内。
- Codex sidecar 图像占位、导入生成图、运行 sidecar API image generation 的链路仍在 `WorkflowCanvas.tsx` 内。
- Visual Reverse、详情页单屏生成、长图拼接等辅助业务流程仍在 `WorkflowCanvas.tsx` 内。
- `WorkflowCanvas.tsx` 仍承担大量状态入口和 UI 生命周期接线；下一轮如果继续，需要重新按小 Phase 选择一个职责拆，不要一次性大拆。

### Phase 9A - Extract Canvas Top Bar

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-shell/CanvasTopBar.tsx`。
- 将 `TopBar`、`ApiSettingsModal`、API settings 默认状态、本地草稿读写、服务端读取 / 保存、旧 localStorage 草稿迁移和连接测试状态从 `WorkflowCanvas.tsx` 移入 `CanvasTopBar.tsx`。
- `WorkflowCanvas.tsx` 只保留 `TopBar` import 和 JSX 调用。
- 图片上传 helper 仍保留在 `WorkflowCanvas.tsx`，没有混入 TopBar 模块。
- `getReasoningModelId` / `getImageModelId` / `getReasoningModelConfigId` / `getImageModelConfigId` 暂留 `WorkflowCanvas.tsx`，避免本 Phase 扩大到运行时模型解析链路。
- `WorkflowCanvas.tsx` 从约 6750 行降到约 5764 行。
- `CanvasTopBar.tsx` 当前约 997 行。
- 未修改 API route。
- 未修改 provider / model mapping / request payload semantics。
- 未修改 crop / expand / redraw / generation executor 语义。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent。

验证结果：

- `git diff --check` 通过。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- Playwright CLI 浏览器冒烟通过：打开已有项目，`.react-flow` 和顶部 `API 设置` 按钮存在；点击后 `模型接口配置` dialog 渲染；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260605-211444`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 9B。
- Phase 9B 建议开始拆 Canvas asset / history 具体动作；面板列表状态已抽离，下一刀只处理资产 / 历史动作入口，不同时迁移导入 / 导出 / 上传 / 粘贴链路。

### Phase 9B - Extract Canvas Asset / History Actions

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-panels/use-asset-history-actions.ts`。
- 将资产 / 历史 modal 的具体动作从 `WorkflowCanvas.tsx` 移入 `useCanvasAssetHistoryActions`。
- 迁移动作包括：使用资产、删除资产、上传资产、资产拖拽 payload、使用历史项、删除历史项、保存历史项到资产、批量删除历史、批量下载历史、批量保存历史到资产。
- `WorkflowCanvas.tsx` 只保留 hook 参数、返回 handler 和 `WorkflowModals` actions 接线。
- 更新 `scripts/verify-canvas-assets.mjs`，让删除资产同步清理 `canvasAssetRefs` 的 guardrail 跟随新 hook 文件。
- `WorkflowCanvas.tsx` 从约 5764 行降到约 5619 行。
- `use-asset-history-actions.ts` 当前约 241 行。
- 未修改 `asset-history-service.ts` 默认行为。
- 未修改 API route、asset / history 返回结构。
- 未迁移画布图片上传 / 粘贴 / 拖放、导入 JSON、Codex sidecar 或 Visual Reverse / 详情页业务流程。
- 未修改 crop / expand / redraw / generation executor 语义。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API。

验证结果：

- `git diff --check` 通过。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-assets.mjs` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- Playwright CLI 浏览器冒烟通过：打开已有项目，`.react-flow` 存在；资产弹窗和历史弹窗可打开；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260605-214037`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 9C。
- Phase 9C 建议拆画布图片输入链路：图片上传、粘贴、拖放和相关 image helper；不要同时迁移 Codex sidecar 或 Visual Reverse / 详情页流程。

### Phase 9C - Extract Canvas Image Input Actions

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-interactions/canvas-image-input-helpers.ts`。
- 新增 `src/components/workflow/canvas-interactions/use-canvas-image-input-actions.ts`。
- 将画布图片输入 helper 从 `WorkflowCanvas.tsx` 移出，包括图片文件判断、图片尺寸读取、稳定图片源上传、粘贴 URL 读取和 image artifact 构建。
- 将图片上传到已有节点 / 新建节点、粘贴多图、图片文件拖放、隐藏图片 input ref、paste 指针位置和 paste 监听移入 `useCanvasImageInputActions`。
- `WorkflowCanvas.tsx` 保留图片输入 hook 接线、资产拖放 wrapper 和 JSX handler 传递。
- 资产拖放仍留在 `WorkflowCanvas.tsx` wrapper 中区分 asset payload 和 image file drop，没有迁回资产 / 历史 modal 动作。
- `uploadWorkflowStableImageSource` 和 `readImageDimensions` 改为从 helper 导入，继续供 Codex sidecar / 详情页链路复用；未修改 API route 或请求语义。
- `WorkflowCanvas.tsx` 从约 5619 行降到约 5143 行。
- `canvas-image-input-helpers.ts` 当前约 201 行。
- `use-canvas-image-input-actions.ts` 当前约 428 行。
- 未修改 `asset-history-service.ts` 默认行为。
- 未修改 API route、provider / model mapping / request payload semantics。
- 未迁移导入 JSON、Codex sidecar 或 Visual Reverse / 详情页业务流程。
- 未修改 crop / expand / redraw / generation executor 语义。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API。

验证结果：

- `git diff --check` 通过。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `npm.cmd run verify:clipboard-images` 通过。
- `node scripts\verify-canvas-assets.mjs` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- Playwright CLI 浏览器冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow`、`.react-flow__pane` 和隐藏图片 input 均存在；脚本监听到的 console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260605-220147`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 9D。
- Phase 9D 建议继续按小步拆一个剩余职责，优先在导入 JSON / 项目入口动作和 Codex sidecar 图像占位链路之间二选一；不要把 Visual Reverse / 详情页流程一起混入。

### Phase 9D - Extract Canvas Import / Project Entry Actions

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-persistence/use-canvas-project-actions.ts`。
- 将项目列表入口、新建项目、删除当前项目、导入 JSON、隐藏 JSON input ref 和导入 input change handler 从 `WorkflowCanvas.tsx` 移入 `useCanvasProjectActions`。
- JSON 导入仍按原逻辑执行 document normalize、节点 asset hydration、canvasGroups / canvasAssetRefs 保留、viewport 恢复、history 重置、server/local persistence 和 lastSavedAt 更新。
- `WorkflowCanvas.tsx` 只保留 project actions hook 参数、返回 handler 和 JSX 接线。
- 更新 `scripts/verify-canvas-project-persistence.mjs`，让导入 JSON 的 canvasGroups / canvasAssetRefs 持久化 guardrail 跟随新的 project actions hook 文件。
- `WorkflowCanvas.tsx` 从约 5143 行降到约 5049 行。
- `use-canvas-project-actions.ts` 当前约 192 行。
- 未修改 project document schema。
- 未修改 API route、provider / model mapping / request payload semantics。
- 未迁移图片上传 / 粘贴 / 拖放、Codex sidecar 或 Visual Reverse / 详情页业务流程。
- 未修改 crop / expand / redraw / generation executor 语义。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API。

验证结果：

- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- Playwright CLI 浏览器冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow`、`.react-flow__pane` 和隐藏 JSON input 均存在；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260605-222630`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 9E。
- Phase 9E 建议继续只选一个剩余职责，优先拆 Codex sidecar 图像占位 / 导入链路；如果该链路牵到 API 或 provider，就停止并改选 Visual Reverse / 详情页辅助流程中的纯前端小块。

### Phase 9E - Extract One-Click Detail Workflow Actions

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-operations/use-detail-page-workflow-actions.ts`。
- 将 `selectedImageNodeForWorkflow` 和 `insertOneClickDetailPageWorkflow` 从 `WorkflowCanvas.tsx` 移入 `useDetailPageWorkflowActions`。
- 一键详情页插入仍按原逻辑执行产品图判定、fallback 画布坐标、模板创建、边引用同步、selection 设置、history commit、工作流命名和 notice。
- `WorkflowCanvas.tsx` 只保留 detail workflow hook 参数、返回 handler 和 `WorkflowModals.workflowActions` 接线。
- 本轮没有继续拆 Codex sidecar，因为完整 sidecar 图像导入 / API 出图链路会牵到现有 API 调用；因此按 9E 规则改选详情页纯前端小块。
- `WorkflowCanvas.tsx` 从约 5049 行降到约 5008 行。
- `use-detail-page-workflow-actions.ts` 当前约 106 行。
- 未修改 API route、provider / model mapping / request payload semantics。
- 未修改详情页生成 / 拼接 API 业务流程。
- 未修改 crop / expand / redraw / generation executor 语义。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API。

验证结果：

- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- Playwright CLI 浏览器冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，打开“工作流”面板，点击“一键详情页”，详情页节点和连线渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260605-225359`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 9F。
- Phase 9F 建议继续只选一个剩余职责；优先拆 Codex sidecar 的纯 helper / placeholder 小块，若牵到 API/provider 则改拆节点图片预览 / 下载 / 主图设置入口。

### Phase 9F - Extract Codex Image Placeholder Actions

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-operations/use-codex-image-placeholder-actions.ts`。
- 将 Codex sidecar 生成中图片占位节点创建入口 `createCodexGeneratingImagePlaceholder` 从 `WorkflowCanvas.tsx` 移入 `useCodexImagePlaceholderActions`。
- 将 `getCodexResultNodePosition`、`getCodexPlaceholderIdFromNode`、`findCodexPlaceholderNode` 和矩形避让 helper 从 `WorkflowCanvas.tsx` 移入 Codex placeholder actions 文件。
- 结果节点位置仍按原逻辑优先放在源图右侧，并避让已有节点；没有源图时仍使用当前视口中心附近 fallback。
- running 占位节点仍使用原 title、eyebrow、status、history entry、source params、`codexPlaceholderId` 和可选 `sourceNodeId`。
- 源图存在时仍创建 source -> placeholder workflow edge，并通过 `ensureReferenceForEdge` 同步引用。
- `WorkflowCanvas.tsx` 只保留 hook 参数接线，以及 Codex 结果导入 / Codex API 出图原有主链路。
- 本轮没有迁移 `loadCodexGeneratedImage`、`insertCodexGeneratedImageToCanvas` 或 `runCodexApiImageGeneration`，避免触碰 `/api/codex-sidecar/image`、fetch、provider 或请求语义。
- `WorkflowCanvas.tsx` 从约 5008 行降到约 4885 行。
- `use-codex-image-placeholder-actions.ts` 当前约 247 行。
- 未修改 API route、provider / model mapping / request payload semantics。
- 未修改 Codex sidecar 结果导入 / Codex API 出图 fetch 语义。
- 未修改 crop / expand / redraw / generation executor 语义。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API。

验证结果：

- `rg -n "fetch\(|/api/|provider|workflow-agent|useWorkflowAgent" src\components\workflow\canvas-operations\use-codex-image-placeholder-actions.ts` 无匹配。
- `rg -n "function doFlowRectsOverlap|function getCodexResultNodePosition|function getCodexPlaceholderIdFromNode|function findCodexPlaceholderNode|createCodexGeneratingImagePlaceholder" src\components\workflow\WorkflowCanvas.tsx` 只剩 hook 返回值和 JSX 接线，无本地 helper 定义。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- 浏览器冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260605-231225`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 9G。
- Phase 9G 建议继续只选一个剩余职责，优先拆节点图片预览 / 下载 / 主图设置入口；如果继续拆 Codex 剩余小块，必须只碰纯前端 helper，不能触碰 API/provider。

### Phase 9G - Extract Node Image Actions

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-operations/use-node-image-actions.ts`。
- 将节点图片预览 `openWorkflowNodeImagePreview`、设为主图 `setWorkflowNodePrimaryImage`、节点图片下载 `downloadWorkflowNodeImage` 和三个 `workflow-node-image-*` 事件监听从 `WorkflowCanvas.tsx` 移入 `useNodeImageActions`。
- 节点图片预览仍按原逻辑优先读取 `sourceImageUrl`，缺失时从 `sourceImageArtifactId` 读取 workflow asset object URL，并通过 `trackAssetObjectUrl` 统一登记 blob URL。
- 设为主图仍按原逻辑更新 image node params，并同步更新引用该节点的下游 references，然后通过 `applyCanvasStateChange("设置图片主图", ...)` 写入 history。
- 节点图片下载仍按原逻辑优先读取 artifact blob，再 fallback 到 image URL blob，随后用同一个 `FormData` 请求 `/api/workflow/node-image-download`。
- `WorkflowCanvas.tsx` 只保留 `useNodeImageActions` 参数接线和 `WorkflowImageLightbox` UI 状态。
- 本轮没有修改 `WorkflowNode.tsx` 的事件派发常量，也没有修改 `/api/workflow/node-image-download` route、payload 或保存语义。
- `WorkflowCanvas.tsx` 从约 4885 行降到约 4700 行。
- `use-node-image-actions.ts` 当前约 237 行。
- 未修改 API route、provider / model mapping / request payload semantics。
- 未修改 Codex sidecar、Visual Reverse 或详情页生成 / 拼接 API 业务流程。
- 未修改 crop / expand / redraw / generation executor 语义。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API route。

验证结果：

- `rg -n "NODE_IMAGE_DOWNLOAD_EVENT|NODE_IMAGE_PREVIEW_EVENT|NODE_IMAGE_SET_PRIMARY_EVENT|openWorkflowNodeImagePreview|setWorkflowNodePrimaryImage|downloadWorkflowNodeImage|getNodeImageFileName|loadWorkflowAssetObjectUrl" src\components\workflow\WorkflowCanvas.tsx` 无匹配。
- `rg -n "provider|workflow-agent|useWorkflowAgent|codex|/api/ai|/api/codex" src\components\workflow\canvas-operations\use-node-image-actions.ts` 无匹配。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- 浏览器 DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。浏览器只读 evaluate 不支持构造 `CustomEvent`，因此本轮未用浏览器触发真实节点图片事件，也未调用真实节点图片下载 API。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260605-233209`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 9H。
- Phase 9H 建议继续只选一个剩余职责，优先从 Codex sidecar 剩余纯前端辅助小块或 Visual Reverse / 详情页生成辅助入口中二选一；如果牵到 API/provider，则停止并缩小范围。

### Phase 9H - Extract Generated Image Result Commit

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-operations/use-generated-image-result-commit.ts`。
- 将 `commitGeneratedImageResult` 从 `WorkflowCanvas.tsx` 移入 `useGeneratedImageResultCommit`。
- 该 hook 继续按原逻辑读取生成图尺寸、尝试写入 workflow asset storage、登记 object URL、构建 image artifact、更新目标 image node success 状态、写入 run history、更新 outputs，并同步下游 references。
- `WorkflowCanvas.tsx` 只保留 hook 参数接线；`runDetailPageScreenGeneration` 和 `runLongImageStitch` 仍调用同名 `commitGeneratedImageResult`。
- 本轮没有迁移 `/api/generate-screen` 或 `/api/workflow/long-image-stitch` 请求主流程，也没有修改 route、payload 或错误语义。
- `WorkflowCanvas.tsx` 从约 4700 行降到约 4592 行。
- `use-generated-image-result-commit.ts` 当前约 158 行。
- 未修改 API route、provider / model mapping / request payload semantics。
- 未修改 Codex sidecar、Visual Reverse 或详情页生成 / 拼接 API 请求主流程。
- 未修改 crop / expand / redraw / generation executor 语义。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API route。

验证结果：

- `rg -n "const commitGeneratedImageResult = useCallback|commitGeneratedImageResult|useGeneratedImageResultCommit" src\components\workflow\WorkflowCanvas.tsx` 只剩 hook 接线和调用点。
- `rg -n "fetch\(|/api/|provider|workflow-agent|useWorkflowAgent|codex|generate-screen|long-image-stitch" src\components\workflow\canvas-operations\use-generated-image-result-commit.ts` 无匹配。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- 浏览器 DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260605-235055`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 9I。
- Phase 9I 建议继续只选一个剩余职责，优先拆 canvas group / layout / highlight 这类纯前端入口；如果拆 Visual Reverse / 详情页辅助流程，必须只拆非请求 helper，不移动 fetch。

### Phase 9I - Extract Canvas Group Actions

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-interactions/use-canvas-group-actions.ts`。
- 将空白分组命中判断、分组创建、重命名、解组、选区布局、组内布局和图片节点高亮切换从 `WorkflowCanvas.tsx` 移入 `useCanvasGroupActions`。
- 将 group bounds、selected nodes bounds、node center 和 layout item 这些分组 / 布局前端 helper 移到同一 hook 文件中，`WorkflowCanvas.tsx` 只保留 helper 调用和 hook 接线。
- 分组创建仍使用原 notice、history label、selection 设置和已有组检查；解组仍保留组内节点并选中组内节点。
- 选区布局和组内布局仍使用原 `CANVAS_LAYOUT_GAP`，并通过同一 `applyCanvasStateChange` 写入 history。
- 图片节点高亮仍使用原 history label、notice 和 context menu 关闭行为。
- `WorkflowCanvas.tsx` 从约 4592 行降到约 4387 行。
- `use-canvas-group-actions.ts` 当前约 316 行。
- 未修改 group dragging、selection drag、node dragging、edge mutation 或 React Flow stage 行为。
- 未修改 API route、provider / model mapping / request payload semantics。
- 未修改 crop / expand / redraw / generation executor 语义。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API route。

验证结果：

- `rg -n "fetch\(|/api/|provider|workflow-agent|useWorkflowAgent|codex|generate-screen|long-image-stitch" src\components\workflow\canvas-interactions\use-canvas-group-actions.ts` 无匹配。
- `rg -n "createCanvasGroupId|layoutCanvasNodeIds|getWorkflowNodeLayoutItem|findWorkflowCanvasGroupForNode|createCanvasGroup\(|layoutCanvasItems|getCanvasItemsBounds|CanvasLayoutItem|CanvasLayoutMode|CANVAS_GROUP_PADDING" src\components\workflow\WorkflowCanvas.tsx` 无匹配。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过；第一次 240s 超时，单独延长超时重跑通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-canvas-groups.mjs` 通过。
- `npm.cmd run verify:node-snapping` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- 浏览器 DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260606-000631`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 9J。
- Phase 9J 建议继续只选一个剩余职责，优先拆 Visual Reverse / 详情页生成辅助流程里的非请求 helper，或拆 Codex sidecar 剩余纯前端辅助小块；若牵到 API/provider/fetch 主流程，立即停止并缩小范围。

### Phase 9J - Extract Visual Reverse Image Input Helpers

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-operations/visual-reverse-helpers.ts`。
- 将 Visual Reverse 的上游图片输入收集逻辑从 `WorkflowCanvas.tsx` 移入 `collectVisualReverseImageInputs`。
- helper 仍按原逻辑先读取 text node references，再补充上游 image edges，并对 image URL / artifactId 去重。
- `runVisualReverse` 仍保留 `/api/ai/reason` fetch、model / modelConfigId / mock 请求参数、running / success / error 状态更新和 notice 语义。
- `WorkflowCanvas.tsx` 从约 4387 行降到约 4354 行。
- `visual-reverse-helpers.ts` 当前约 69 行。
- 未修改 API route、provider / model mapping / request payload semantics。
- 未移动 `/api/ai/reason` 请求主流程。
- 未修改 crop / expand / redraw / generation executor 语义。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API route。

验证结果：

- `rg -n "fetch\(|/api/|provider|useWorkflowAgent|modelConfigId|NEXT_PUBLIC" src\components\workflow\canvas-operations\visual-reverse-helpers.ts` 无匹配。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- 浏览器 DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260606-003136`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 9K。
- Phase 9K 建议继续只选一个剩余职责，优先拆 Codex sidecar 剩余纯前端辅助小块，或拆详情页生成辅助流程里的非请求 helper；若牵到 API/provider/fetch 主流程，立即停止并缩小范围。

### Phase 9K - Extract Detail Page Generation Helpers

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-operations/detail-page-generation-helpers.ts`。
- 将详情页屏幕节点判定、长图拼接节点判定、屏幕配置读取和长图拼接节点创建从 `WorkflowCanvas.tsx` 移入 detail page helper。
- `readDetailPageScreenConfig` 仍按原逻辑读取 `detailPageScreen`，保留 `imageCount` 上限、`aspectRatio` fallback、`resolution` fallback 和产品图输入过滤。
- `createLongImageStitchCanvasNode` 仍按原逻辑创建本地长图拼接 image node，保留 title、eyebrow、workflowRole、prompt、model、aspectRatio、quality、resolution 和 display size。
- `runDetailPageScreenGeneration` 和 `runLongImageStitch` 仍保留 `/api/generate-screen`、`/api/workflow/long-image-stitch` fetch 主流程。
- `WorkflowCanvas.tsx` 从约 4354 行降到约 4266 行。
- `detail-page-generation-helpers.ts` 当前约 96 行。
- 未修改 API route、provider / model mapping / request payload semantics。
- 未移动 `/api/generate-screen` 或 `/api/workflow/long-image-stitch` 请求主流程。
- 未修改 crop / expand / redraw / generation executor 语义。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API route。

验证结果：

- `rg -n "function getWorkflowRole|type DetailPageScreenConfig|function isDetailPageScreenNode|function isDetailPageStitchNode|function readDetailPageScreenConfig|function createLongImageStitchCanvasNode|DETAIL_PAGE_MAX_SCREEN_COUNT|DETAIL_PAGE_SCREEN_WORKFLOW_ROLE|DETAIL_PAGE_STITCH_WORKFLOW_ROLE" src\components\workflow\WorkflowCanvas.tsx` 无匹配。
- `rg -n "fetch\(|/api/|provider|useWorkflowAgent|modelConfigId|NEXT_PUBLIC|generate-screen|long-image-stitch" src\components\workflow\canvas-operations\detail-page-generation-helpers.ts` 无匹配。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- 浏览器 DOM 冒烟通过：启动 dev server 后打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260606-084426`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 9L。
- Phase 9L 建议继续只选一个剩余职责，优先拆 Codex sidecar 剩余纯前端辅助小块，或继续清理 `WorkflowCanvas.tsx` 中可独立的小型前端 helper；若牵到 API/provider/fetch 主流程，立即停止并缩小范围。

### Phase 9L - Extract Model Reference Image Helpers

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-operations/model-reference-image-helpers.ts`。
- 将 `blobToDataUrl`、参考图 canvas 压缩、模型参考图 data URL 转换、`resolveModelImageUrl`、`resolvePixelLockSourceImageUrl` 和图片生成诊断日志从 `WorkflowCanvas.tsx` 移入 model reference helper。
- `WorkflowCanvas.tsx` 继续保留 Codex API 出图、Visual Reverse、详情页单屏生成和长图拼接的请求主流程，只调用 helper 解析参考图 URL。
- 新 helper 仅保留读取 blob/data 参考图所需的普通 `fetch(url)`，未移动或新增 `/api/*` route 请求主流程。
- `WorkflowCanvas.tsx` 从约 4266 行降到约 4076 行。
- `model-reference-image-helpers.ts` 当前约 214 行。
- 未修改 API route、provider / model mapping / request payload semantics。
- 未移动 `/api/ai/image`、`/api/ai/reason`、`/api/generate-screen` 或 `/api/workflow/long-image-stitch` fetch 主流程。
- 未修改 crop / expand / redraw / generation executor 语义。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API route。

验证结果：

- `rg -n "function blobToDataUrl|function canvasToDataUrl|type ModelReferenceDataUrlOptions|createCompressedModelReferenceDataUrl|blobToModelReferenceDataUrl|shouldInlineImageUrlForModel|function getImageInputKindForDiagnostics|function logWorkflowImageGenerationDiagnostics|async function resolveModelImageUrl|async function resolvePixelLockSourceImageUrl" src\components\workflow\WorkflowCanvas.tsx` 无匹配。
- `rg -n "fetch\(|/api/|provider|workflow-agent|useWorkflowAgent|modelConfigId|NEXT_PUBLIC|generate-screen|long-image-stitch|codex-sidecar" src\components\workflow\canvas-operations\model-reference-image-helpers.ts` 仅匹配普通 blob/data URL 读取 `fetch(url)` 两处，无 `/api/`、provider、Agent 或 route 主流程匹配。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- 浏览器 DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260606-091921`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 9M。
- Phase 9M 建议继续只选一个剩余职责，优先拆 Codex sidecar 剩余纯前端辅助小块，或继续清理 `WorkflowCanvas.tsx` 中独立的小型前端 helper / UI 状态入口；若牵到 API/provider/fetch 主流程，立即停止并缩小范围。

### Phase 9M - Extract Canvas Node Snap Input Helpers

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-core/canvas-node-snap-input.ts`。
- 将 `getWorkflowNodeSnapInput`、图片节点 fallback 尺寸计算、aspect ratio 解析和图片 frame ratio clamp 从 `WorkflowCanvas.tsx` 移入 canvas core helper。
- `WorkflowCanvas.tsx` 只保留 `getWorkflowNodeSnapInput` 导入和调用点，用于 group bounds、selection bounds、node snapping 和节点定位。
- 图片节点仍按原逻辑优先使用 display size，再 fallback 到 source image / aspectRatio；文本节点仍优先使用 measured size，再 fallback 到 textBox size。
- `WorkflowCanvas.tsx` 从约 4076 行降到约 3994 行。
- `canvas-node-snap-input.ts` 当前约 86 行。
- 未修改 API route、provider / model mapping / request payload semantics。
- 未移动任何 fetch 或 `/api/*` 请求主流程。
- 未修改 crop / expand / redraw / generation executor 语义。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API route。

验证结果：

- `rg -n "getAspectRatioValue|getFallbackImageNodeSnapSize|IMAGE_FRAME_MIN_RATIO|IMAGE_FRAME_MAX_RATIO|function getWorkflowNodeSnapInput|NodeSnapInput" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-core\canvas-node-snap-input.ts` 确认本地实现只存在于新 helper，`WorkflowCanvas.tsx` 仅保留导入和调用点。
- `rg -n "fetch\(|/api/|provider|workflow-agent|useWorkflowAgent|codex|modelConfigId|NEXT_PUBLIC" src\components\workflow\canvas-core\canvas-node-snap-input.ts` 无匹配。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `npm.cmd run verify:node-snapping` 通过。
- `node scripts\verify-canvas-groups.mjs` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- 浏览器 DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260606-094512`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 9N。
- Phase 9N 建议继续只选一个剩余职责，优先拆 `WorkflowCanvas.tsx` 中独立的小型前端 helper / UI 状态入口；若牵到 API/provider/fetch 主流程，立即停止并缩小范围。

### Phase 9N - Extract Image Context Menu Actions

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-interactions/use-image-context-menu-actions.ts`。
- 将图片节点右键菜单的目标节点识别、浮层位置 clamp、菜单打开、菜单关闭和 add/reference 菜单互斥清理从 `WorkflowCanvas.tsx` 移入 hook。
- `WorkflowCanvas.tsx` 只保留 image context menu state、hook 接线和 `ImageNodeContextMenu` JSX。
- 右键图片节点打开菜单、右键非图片节点关闭菜单、右键菜单自身不冒泡、编辑区域不拦截行为保持等价。
- `WorkflowCanvas.tsx` 从约 3994 行降到约 3949 行。
- `use-image-context-menu-actions.ts` 当前约 80 行。
- 未修改 API route、provider / model mapping / request payload semantics。
- 未移动任何 fetch 或 `/api/*` 请求主流程。
- 未修改 crop / expand / redraw / generation executor 语义。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API route。

验证结果：

- `rg -n "getFloatingMenuPosition|getNodeIdFromEventTarget|handleCanvasContextMenu|useImageContextMenuActions|ImageContextMenuState" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-interactions\use-image-context-menu-actions.ts` 确认右键菜单本地实现只存在于新 hook，`WorkflowCanvas.tsx` 仅保留导入和接线。
- `rg -n "fetch\(|/api/|provider|workflow-agent|useWorkflowAgent|codex|modelConfigId|NEXT_PUBLIC|historyService|assetService" src\components\workflow\canvas-interactions\use-image-context-menu-actions.ts` 无匹配。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- 浏览器 DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260606-103315`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 9O。
- Phase 9O 建议继续只选一个剩余职责，优先拆 `WorkflowCanvas.tsx` 中独立的小型前端 helper / UI 状态入口；若牵到 API/provider/fetch 主流程，立即停止并缩小范围。

### Phase 9O - Extract Workflow Node Result Helpers

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-operations/workflow-node-result-helpers.ts`。
- 将节点 history upsert、artifact upsert、outputs artifactIds 更新和稳定图片尺寸 fallback helper 从 `WorkflowCanvas.tsx` 移入新 helper。
- `WorkflowCanvas.tsx` 只保留 helper 导入、调用点和传给既有 runner 的参数。
- `getImageUrlFromCanvasNode` 继续留在 `WorkflowCanvas.tsx`，因为它依赖 Agent 图片适配器，本阶段不移动 Agent 相关边界。
- `WorkflowCanvas.tsx` 从约 3949 行降到约 3930 行。
- `workflow-node-result-helpers.ts` 当前约 31 行。
- 未移动 `loadCodexGeneratedImage`，因为它包含 `/api/codex-sidecar/image` 请求主链路。
- 未修改 API route、provider / model mapping / request payload semantics。
- 未移动任何 fetch 或 `/api/*` 请求主流程。
- 未修改 crop / expand / redraw / generation executor 语义。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API route。

验证结果：

- `rg -n "function upsertNodeHistoryEntry|function upsertNodeArtifact|function getStableWorkflowImageDimension|function updateNodeOutputArtifacts" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-operations\workflow-node-result-helpers.ts` 确认本地实现只存在于新 helper，`WorkflowCanvas.tsx` 仅保留导入和调用点。
- `rg -n "fetch\(|/api/|provider|workflow-agent|useWorkflowAgent|codex|modelConfigId|NEXT_PUBLIC|historyService|assetService" src\components\workflow\canvas-operations\workflow-node-result-helpers.ts` 无匹配。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- 浏览器 DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260606-110930`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 9P。
- Phase 9P 建议继续只选一个剩余职责，优先拆 `WorkflowCanvas.tsx` 中独立的小型前端 helper / UI 状态入口；若牵到 API/provider/fetch 主流程，立即停止并缩小范围。

### Phase 9P - Extract Codex Reference Image Helpers

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-operations/codex-reference-image-helpers.ts`。
- 将 Codex reference image URL 类型判断和本地 workflow image asset 可读性判断从 `WorkflowCanvas.tsx` 移入新 helper。
- `WorkflowCanvas.tsx` 只保留 helper 导入和调用点。
- `WorkflowCanvas.tsx` 从约 3930 行降到约 3918 行。
- `codex-reference-image-helpers.ts` 当前约 18 行。
- 新 helper 中的 `/api/asset-media/`、`/api/history-media/` 仅用于 URL 类型分类，不是 fetch 或 API 请求主流程。
- 未移动 `loadCodexGeneratedImage`、`insertCodexGeneratedImageToCanvas` 或 `runCodexApiImageGeneration`。
- 未修改 API route、provider / model mapping / request payload semantics。
- 未移动任何 fetch 或 `/api/*` 请求主流程。
- 未修改 crop / expand / redraw / generation executor 语义。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API route。

验证结果：

- `rg -n "function getCodexReferenceImageUrlKind|async function hasReadableWorkflowImageAsset|getCodexReferenceImageUrlKind|hasReadableWorkflowImageAsset|classifyImageUrl" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-operations\codex-reference-image-helpers.ts` 确认本地实现只存在于新 helper，`WorkflowCanvas.tsx` 仅保留导入和调用点。
- `rg -n "fetch\(|provider|workflow-agent|useWorkflowAgent|codex-sidecar|modelConfigId|NEXT_PUBLIC|historyService|assetService" src\components\workflow\canvas-operations\codex-reference-image-helpers.ts` 无匹配。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- 浏览器 DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260606-112914`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 9Q。
- Phase 9Q 建议继续只选一个剩余职责，优先拆 `WorkflowCanvas.tsx` 中独立的小型前端 helper / UI 状态入口；若牵到 API/provider/fetch 主流程，立即停止并缩小范围。

### Phase 9Q - Extract Workflow Run State Helpers

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-operations/workflow-run-state-helpers.ts`。
- 将取消错误构建 / 判断、运行错误文案归一化、图片节点 resting status 计算和中断生成状态清理从 `WorkflowCanvas.tsx` 移入新 helper。
- `WorkflowCanvas.tsx` 只保留 helper 导入、调用点和传给既有 runner 的参数。
- `WorkflowCanvas.tsx` 从约 3918 行降到约 3865 行。
- `workflow-run-state-helpers.ts` 当前约 62 行。
- `getRedrawResultNodePosition` 继续留在 `WorkflowCanvas.tsx`，避免本 Phase 牵动 redraw 结果定位边界。
- 未移动任何 fetch 或 `/api/*` 请求主流程。
- 未修改 API route、provider / model mapping / request payload semantics。
- 未修改 crop / expand / redraw / generation executor 语义。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API route。

验证结果：

- `rg -n "function buildCancelledGenerationError|function isCancelledGenerationError|function normalizeWorkflowRunErrorMessage|function getImageNodeRestingStatus|function clearInterruptedImageGeneration|buildCancelledGenerationError|isCancelledGenerationError|normalizeWorkflowRunErrorMessage|getImageNodeRestingStatus|clearInterruptedImageGeneration" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-operations\workflow-run-state-helpers.ts` 确认本地实现只存在于新 helper，`WorkflowCanvas.tsx` 仅保留导入和调用点。
- `rg -n "fetch\(|/api/|provider|workflow-agent|useWorkflowAgent|codex-sidecar|modelConfigId|NEXT_PUBLIC|historyService|assetService" src\components\workflow\canvas-operations\workflow-run-state-helpers.ts` 无匹配。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- 浏览器 DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260606-120043`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 9R。
- Phase 9R 建议继续只选一个剩余职责，优先拆 `WorkflowCanvas.tsx` 中仍独立的小型前端 helper / UI 状态入口；若牵到 API/provider/fetch 主流程，立即停止并缩小范围。

### Phase 9R - Extract Canvas Asset Drag Helpers

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-interactions/canvas-asset-drag-helpers.ts`。
- 将资产拖拽 MIME、拖拽类型判断和资产拖拽 payload 解析从 `WorkflowCanvas.tsx` 移入新 helper。
- `WorkflowCanvas.tsx` 只保留 helper 导入和调用点；资产面板 hook 接口暂不变，仍通过 `assetDragMime` 参数接收 MIME。
- `WorkflowCanvas.tsx` 从约 3865 行降到约 3847 行。
- `canvas-asset-drag-helpers.ts` 当前约 21 行。
- `resolveCanvasAssetSourceForWrite` 继续留在 `WorkflowCanvas.tsx`，因为它包含 blob 读取和普通 `fetch(url)`，本 Phase 不移动 fetch 边界。
- 未移动任何 fetch 或 `/api/*` 请求主流程。
- 未修改 API route、provider / model mapping / request payload semantics。
- 未修改 asset / history 返回结构或资产 / 历史 modal 具体动作语义。
- 未修改 crop / expand / redraw / generation executor 语义。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API route。

验证结果：

- `rg -n "const ASSET_DRAG_MIME|function hasAssetDragTransfer|function readAssetDragPayload|ASSET_DRAG_MIME|hasAssetDragTransfer|readAssetDragPayload" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-interactions\canvas-asset-drag-helpers.ts` 确认本地实现只存在于新 helper，`WorkflowCanvas.tsx` 仅保留导入和调用点。
- `rg -n "fetch\(|/api/|provider|workflow-agent|useWorkflowAgent|codex|modelConfigId|NEXT_PUBLIC|historyService|assetService" src\components\workflow\canvas-interactions\canvas-asset-drag-helpers.ts` 无匹配。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- 浏览器 DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260606-121235`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 9S。
- Phase 9S 建议继续只选一个剩余职责，优先拆 `WorkflowCanvas.tsx` 中仍独立的小型前端 helper；不要碰 API/provider/fetch 主流程或 history / selection / overlay / notice 行为。

### Phase 9S - Extract Workflow Node Param Helpers

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-core/workflow-node-param-helpers.ts`。
- 将图片 prompt box 高度上下限、prompt box 高度 clamp 和节点参数是否进入 history 的判断从 `WorkflowCanvas.tsx` 移入新 helper。
- `WorkflowCanvas.tsx` 只保留 helper 导入和调用点。
- `WorkflowCanvas.tsx` 从约 3847 行降到约 3841 行。
- `workflow-node-param-helpers.ts` 当前约 14 行。
- `isEditableEventTarget` 继续留在 `WorkflowCanvas.tsx`，本 Phase 只处理节点参数 helper。
- 未移动任何 fetch 或 `/api/*` 请求主流程。
- 未修改 API route、provider / model mapping / request payload semantics。
- 未修改 history / undo / redo 语义；只移动原有 history 判断 helper。
- 未修改 selection、overlay、notice 行为。
- 未触碰 Agent / provider / API route。

验证结果：

- `rg -n "IMAGE_PROMPT_BOX_MIN_HEIGHT|IMAGE_PROMPT_BOX_MAX_HEIGHT|shouldTrackNodeParamsHistory|clampImagePromptBoxHeight" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-core\workflow-node-param-helpers.ts` 确认本地实现只存在于新 helper，`WorkflowCanvas.tsx` 仅保留导入和调用点。
- `rg -n "fetch\(|/api/|provider|workflow-agent|useWorkflowAgent|codex|modelConfigId|NEXT_PUBLIC|historyService|assetService" src\components\workflow\canvas-core\workflow-node-param-helpers.ts` 无匹配。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- 浏览器 DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260606-122226`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 9T。
- Phase 9T 建议继续只选一个剩余职责，优先拆 `WorkflowCanvas.tsx` 中仍独立的小型前端 helper；如果牵到 API/provider/fetch 主流程、history 语义或 selection / overlay / notice 行为，立即缩小范围。

### Phase 9T - Extract Codex Canvas Image Event Helpers

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-operations/codex-canvas-image-event-helpers.ts`。
- 将 Codex sidecar 画布图片最终事件判定从 `WorkflowCanvas.tsx` 移入新 helper。
- `WorkflowCanvas.tsx` 只保留 helper 导入和调用点。
- `WorkflowCanvas.tsx` 从约 3841 行降到约 3835 行。
- `codex-canvas-image-event-helpers.ts` 当前约 9 行。
- `loadCodexGeneratedImage` 继续留在 `WorkflowCanvas.tsx`，因为它包含 `/api/codex-sidecar/image` fetch 主流程。
- 未移动 `insertCodexGeneratedImageToCanvas` 或 `runCodexApiImageGeneration`。
- 未移动任何 fetch 或 `/api/*` 请求主流程。
- 未修改 API route、provider / model mapping / request payload semantics。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API route。

验证结果：

- `rg -n "function isFinalCodexCanvasImageEvent|isFinalCodexCanvasImageEvent" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-operations\codex-canvas-image-event-helpers.ts` 确认本地实现只存在于新 helper，`WorkflowCanvas.tsx` 仅保留导入和调用点。
- `rg -n "fetch\(|/api/|provider|workflow-agent|useWorkflowAgent|modelConfigId|NEXT_PUBLIC|historyService|assetService" src\components\workflow\canvas-operations\codex-canvas-image-event-helpers.ts` 无匹配。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- 浏览器 DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260606-123519`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 9U。
- Phase 9U 建议继续只选一个剩余职责，优先拆 `WorkflowCanvas.tsx` 中仍独立的小型前端 helper；如果牵到 API/provider/fetch 主流程、history 语义或 selection / overlay / notice 行为，立即缩小范围。

### Phase 9U - Extract Canvas Editable Target Helpers

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-interactions/canvas-editable-target-helpers.ts`。
- 将画布输入 / 拖拽链路使用的 editable target wrapper 从 `WorkflowCanvas.tsx` 移入新 helper。
- `WorkflowCanvas.tsx` 只保留 helper 导入和传给 `useCanvasImageInputActions` 的调用点。
- `WorkflowCanvas.tsx` 从约 3835 行降到约 3831 行。
- `canvas-editable-target-helpers.ts` 当前约 6 行。
- 未移动任何 fetch 或 `/api/*` 请求主流程。
- 未修改 API route、provider / model mapping / request payload semantics。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API route。

验证结果：

- `rg -n "function isEditableEventTarget|isEditableEventTarget|isCanvasEditableEventTarget" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-interactions\canvas-editable-target-helpers.ts` 确认本地实现只存在于新 helper，`WorkflowCanvas.tsx` 仅保留导入和调用点。
- `rg -n "fetch\(|/api/|provider|workflow-agent|useWorkflowAgent|codex|modelConfigId|NEXT_PUBLIC|historyService|assetService" src\components\workflow\canvas-interactions\canvas-editable-target-helpers.ts` 无匹配。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- 浏览器 DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260606-130010`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 9V。
- Phase 9V 建议继续只选一个剩余职责；下一步可考虑纯 count/helper 级别的小块，但仍不碰 API/provider/fetch 主流程、history 语义或 selection / overlay / notice 行为。

### Phase 9V - Extract Image Generation Request Helpers

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-operations/image-generation-request-helpers.ts`。
- 将图片生成请求数量计算 helper 从 `WorkflowCanvas.tsx` 移入新 helper，包括 multiplier 解析和 1-8 数量 clamp。
- `WorkflowCanvas.tsx` 只保留 helper 导入和调用点。
- `WorkflowCanvas.tsx` 从约 3831 行降到约 3824 行。
- `image-generation-request-helpers.ts` 当前约 6 行。
- 未移动 `/api/ai/image`、Codex API 出图 fetch、provider、model mapping 或 request payload semantics。
- 未移动任何 fetch 或 `/api/*` 请求主流程。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API route。

验证结果：

- `rg -n "function getImageCountForRequest|getImageCountForRequest" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-operations\image-generation-request-helpers.ts` 确认本地实现只存在于新 helper，`WorkflowCanvas.tsx` 仅保留导入和调用点。
- `rg -n "fetch\(|/api/|provider|workflow-agent|useWorkflowAgent|modelConfigId|NEXT_PUBLIC|historyService|assetService" src\components\workflow\canvas-operations\image-generation-request-helpers.ts` 无匹配。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- 浏览器 DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260606-131429`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 9W。
- Phase 9W 建议继续只选一个剩余职责，优先拆 `WorkflowCanvas.tsx` 中仍独立的小型前端 helper；如果牵到 API/provider/fetch 主流程、history 语义或 selection / overlay / notice 行为，立即缩小范围。

### Phase 9W - Extract Workflow Node Event Contracts

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-operations/workflow-node-event-contracts.ts`。
- 将生成取消、节点 resize history、图片预览 / 下载 / 设主图、Redraw / Outpaint / Crop submit / exit 的事件名集中到共享事件契约文件。
- 将 Redraw / Outpaint / Crop submit detail 类型从 `WorkflowCanvas.tsx` 移入共享事件契约文件。
- `WorkflowCanvas.tsx` 只保留事件契约导入、事件监听和处理逻辑。
- `WorkflowNode.tsx` 和 `use-node-image-actions.ts` 不再重复定义节点图片事件名，统一从共享事件契约导入。
- `RedrawSubmitEventDetail` 使用泛型承载 process mode 类型，`WorkflowCanvas.tsx` 继续显式绑定 `ImageRedrawProcessMode`，保持 executor boundary guardrail 等价。
- `WorkflowCanvas.tsx` 从约 3824 行降到约 3796 行。
- `WorkflowNode.tsx` 当前约 1059 行。
- `use-node-image-actions.ts` 当前约 240 行。
- `workflow-node-event-contracts.ts` 当前约 73 行。
- 未移动任何 fetch 或 `/api/*` 请求主流程。
- 未修改 API route、provider / model mapping / request payload semantics。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API route。

验证结果：

- `rg -n "minai:workflow-cancel-image-generation|minflow:workflow-node-resize-history|minflow:workflow-node-image-download|minflow:workflow-node-image-preview|minflow:workflow-node-image-set-primary|minflow:workflow-node-image-redraw-submit|minflow:workflow-node-redraw-exit|minflow:workflow-node-image-expand-submit|minflow:workflow-node-expand-exit|minflow:workflow-node-image-crop-submit|minflow:workflow-node-crop-exit" src\components\workflow` 确认事件字符串只在共享事件契约文件定义。
- `rg -n "fetch\(|/api/|provider|workflow-agent|useWorkflowAgent|modelConfigId|NEXT_PUBLIC|historyService|assetService" src\components\workflow\canvas-operations\workflow-node-event-contracts.ts` 无匹配。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- `npm.cmd run build` 第一次在 184 秒工具超时，未返回构建错误；确认残留 build 进程已退出后，用更长超时重跑通过。
- 浏览器 DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260606-133302`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 9X。
- Phase 9X 建议继续只选一个剩余职责，优先拆 `WorkflowCanvas.tsx` 中仍独立的小型前端 helper；如果牵到 API/provider/fetch 主流程、history 语义或 selection / overlay / notice 行为，立即缩小范围。

### Phase 9X - Extract Workflow Connection Edge Renderer

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-shell/WorkflowConnectionEdge.tsx`。
- 将 `WorkflowConnectionEdge` 和 `edgeTypes` 从 `WorkflowCanvas.tsx` 移入新 shell 文件，并导出 `workflowCanvasEdgeTypes`。
- `WorkflowCanvas.tsx` 只保留 `workflowCanvasEdgeTypes` 导入和 React Flow `edgeTypes` prop 接线。
- Bezier path、`BaseEdge`、active / flow className、inline stroke style 和 flow segment 渲染保持原样。
- `WorkflowCanvas.tsx` 从约 3796 行降到约 3735 行。
- `WorkflowConnectionEdge.tsx` 当前约 64 行。
- 未修改 CSS、节点 / 连线 mutation 逻辑或 edge data 语义。
- 未移动任何 fetch 或 `/api/*` 请求主流程。
- 未修改 API route、provider / model mapping / request payload semantics。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API route。

验证结果：

- `rg -n "BaseEdge|getBezierPath|WorkflowConnectionEdge|workflowCanvasEdgeTypes|EdgeProps|EdgeTypes" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-shell\WorkflowConnectionEdge.tsx` 确认 edge renderer 实现只存在于新 shell 文件，`WorkflowCanvas.tsx` 仅保留导入和 prop 接线。
- `rg -n "fetch\(|/api/|provider|workflow-agent|useWorkflowAgent|modelConfigId|NEXT_PUBLIC|historyService|assetService" src\components\workflow\canvas-shell\WorkflowConnectionEdge.tsx` 无匹配。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- 浏览器 DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260606-140502`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 9Y。
- Phase 9Y 建议继续只选一个剩余职责，优先拆 `WorkflowCanvas.tsx` 中仍独立的小型前端 helper；如果牵到 API/provider/fetch 主流程、history 语义或 selection / overlay / notice 行为，立即缩小范围。

### Phase 9Y - Extract Visual Reverse Prompt Constant

状态：complete

完成结果：

- 将 `DEFAULT_VISUAL_REVERSE_PROMPT` 从 `WorkflowCanvas.tsx` 移入 `src/components/workflow/canvas-operations/visual-reverse-helpers.ts`。
- `WorkflowCanvas.tsx` 只保留常量导入和既有使用点。
- 提示词字符串内容保持完全一致，未修改 prompt 语义。
- `/api/ai/reason` fetch 和 request payload semantics 仍保留在原处，未移动。
- `WorkflowCanvas.tsx` 从约 3735 行降到约 3732 行。
- `visual-reverse-helpers.ts` 当前约 72 行。
- 未移动任何 fetch 或 `/api/*` 请求主流程。
- 未修改 API route、provider / model mapping / request payload semantics。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API route。

验证结果：

- `rg -n "DEFAULT_VISUAL_REVERSE_PROMPT|请基于引用图片反推出适合后续生成图片的详细中文提示词" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-operations\visual-reverse-helpers.ts` 确认提示词字符串只在 helper 定义，`WorkflowCanvas.tsx` 仅保留导入和使用点。
- `rg -n "fetch\(|/api/|provider|modelConfigId|NEXT_PUBLIC|historyService|assetService" src\components\workflow\canvas-operations\visual-reverse-helpers.ts` 无匹配。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- 浏览器 DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260606-141748`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 9Z。
- Phase 9Z 建议继续只选一个剩余职责；优先拆不含 fetch / API / provider / Agent adapter 的纯前端 helper。若候选 helper 牵到请求主流程、history 语义或 selection / overlay / notice 行为，立即缩小范围。

### Phase 9Z - Extract Workflow Node Types

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-shell/WorkflowNodeTypes.ts`。
- 将 React Flow `workflowNode` 类型注册从 `WorkflowCanvas.tsx` 移入新 shell 文件，并导出 `workflowCanvasNodeTypes`。
- `WorkflowCanvas.tsx` 不再直接导入 `WorkflowNode` 或持有本地 `nodeTypes`。
- `WorkflowCanvas.tsx` 只保留 `workflowCanvasNodeTypes` 导入和 React Flow `nodeTypes` prop 接线。
- 未修改 `WorkflowNode` 组件、节点 data 结构或 React Flow 节点行为。
- `WorkflowCanvas.tsx` 从约 3732 行降到约 3727 行。
- `WorkflowNodeTypes.ts` 当前约 6 行。
- 未移动任何 fetch 或 `/api/*` 请求主流程。
- 未修改 API route、provider / model mapping / request payload semantics。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API route。

验证结果：

- `rg -n "import WorkflowNode|const nodeTypes|workflowCanvasNodeTypes|NodeTypes" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-shell\WorkflowNodeTypes.ts` 确认 `WorkflowCanvas.tsx` 只保留 `workflowCanvasNodeTypes` 导入和 prop 接线，节点注册在新 shell 文件。
- `rg -n "fetch\(|/api/|provider|workflow-agent|useWorkflowAgent|modelConfigId|NEXT_PUBLIC|historyService|assetService" src\components\workflow\canvas-shell\WorkflowNodeTypes.ts` 无匹配。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- 浏览器 DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260606-142847`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 10A。
- Phase 10A 建议继续只选一个剩余职责；优先拆不含 fetch / API / provider / Agent adapter 的纯前端 helper。若候选 helper 牵到请求主流程、history 语义或 selection / overlay / notice 行为，立即缩小范围。

### Phase 10A - Extract Workflow Canvas Defaults

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-core/workflow-canvas-defaults.ts`。
- 将 `initialNodes`、`initialEdges`、`DEFAULT_CANVAS_ID`、`CANVAS_LAYOUT_GAP` 和 `CODEX_RESULT_NODE_GAP` 从 `WorkflowCanvas.tsx` 移入新 defaults 文件。
- `WorkflowCanvas.tsx` 只保留 defaults 导入和既有使用点。
- 默认值保持不变：空 nodes、空 edges、`canvas_001`、`72` 和 `76`。
- `WorkflowCanvas.tsx` 从约 3727 行降到约 3723 行。
- `workflow-canvas-defaults.ts` 当前约 7 行。
- 未移动任何 fetch 或 `/api/*` 请求主流程。
- 未修改 API route、provider / model mapping / request payload semantics。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API route。

验证结果：

- `rg -n "initialNodes|initialEdges|DEFAULT_CANVAS_ID|CANVAS_LAYOUT_GAP|CODEX_RESULT_NODE_GAP|workflow-canvas-defaults" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-core\workflow-canvas-defaults.ts` 确认默认值实现只存在于新 defaults 文件，`WorkflowCanvas.tsx` 仅保留导入和使用点。
- `rg -n "fetch\(|/api/|provider|workflow-agent|useWorkflowAgent|modelConfigId|NEXT_PUBLIC|historyService|assetService" src\components\workflow\canvas-core\workflow-canvas-defaults.ts` 无匹配。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- 浏览器 DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260606-144245`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 10B。
- Phase 10B 建议继续只选一个剩余职责；优先拆不含 fetch / API / provider / Agent adapter 的纯前端 helper。若候选 helper 牵到请求主流程、history 语义或 selection / overlay / notice 行为，立即缩小范围。

### Phase 10B - Extract Canvas View Styling Helpers

状态：complete

完成结果：

- 扩展 `src/components/workflow/canvas-shell/canvas-view-constants.ts`。
- 将 minimap 节点颜色计算、grid dot 颜色计算、默认 viewport 和 styled edges 构建从 `WorkflowCanvas.tsx` 移入 view helper。
- `WorkflowCanvas.tsx` 只保留 view helper 导入、`useMemo` / `useCallback` 接线和 React Flow prop 接线。
- minimap 颜色、grid dot 颜色、默认 viewport、edge type / className / data / zIndex 值保持不变。
- `WorkflowCanvas.tsx` 从约 3723 行降到约 3704 行。
- `canvas-view-constants.ts` 当前约 61 行。
- 未移动任何 fetch 或 `/api/*` 请求主流程。
- 未修改 API route、provider / model mapping / request payload semantics。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API route。

验证结果：

- `rg -n "buildWorkflowStyledEdges|getCanvasMinimapNodeColor|getCanvasGridDotColor|DEFAULT_CANVAS_VIEWPORT|minimapNodeColor|gridDotColor|styledEdges" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-shell\canvas-view-constants.ts` 确认 view styling 实现位于 view helper，`WorkflowCanvas.tsx` 仅保留导入和接线。
- `rg -n "fetch\(|/api/|provider|workflow-agent|useWorkflowAgent|modelConfigId|NEXT_PUBLIC|historyService|assetService" src\components\workflow\canvas-shell\canvas-view-constants.ts` 无匹配。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- 浏览器 DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260606-151532`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 10C。
- Phase 10C 建议继续只选一个剩余职责；优先拆不含 fetch / API / provider / Agent adapter 的纯前端 helper。若候选 helper 牵到请求主流程、history 语义或 selection / overlay / notice 行为，立即缩小范围。

### Phase 10C - Extract Asset Creation Dialog Stats Helper

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-panels/asset-creation-dialog-helpers.ts`。
- 将资产创建弹窗的 selected / image / addable / skipped / duplicate 统计计算从 `WorkflowCanvas.tsx` 移入 `buildAddCanvasAssetsDialogStats`。
- `WorkflowCanvas.tsx` 只保留 helper 导入和 `useMemo` 接线。
- 继续复用现有 `detectDuplicateCanvasAssetRefs`，重复资产判断语义保持不变。
- `WorkflowCanvas.tsx` 从约 3704 行降到约 3695 行。
- `asset-creation-dialog-helpers.ts` 当前约 29 行。
- 未移动任何 fetch 或 `/api/*` 请求主流程。
- 未修改 API route、provider / model mapping / request payload semantics。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API route。

验证结果：

- `rg -n "buildAddCanvasAssetsDialogStats|assetCreationStats|AddCanvasAssetsDialogStats|detectDuplicateCanvasAssetRefs" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-panels\asset-creation-dialog-helpers.ts` 确认统计实现位于新 helper，`WorkflowCanvas.tsx` 仅保留导入和接线。
- `rg -n "fetch\(|/api/|provider|workflow-agent|useWorkflowAgent|modelConfigId|NEXT_PUBLIC|historyService|assetService" src\components\workflow\canvas-panels\asset-creation-dialog-helpers.ts` 无匹配。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- 浏览器 DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260606-153629`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 10D。
- Phase 10D 建议继续只选一个剩余职责；优先拆不含 fetch / API / provider / Agent adapter 的纯前端 helper。若候选 helper 牵到请求主流程、history 语义或 selection / overlay / notice 行为，立即缩小范围。

### Phase 10D - Extract Canvas Group View State Helper

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-interactions/canvas-group-view-helpers.ts`。
- 将多选 bounds、group views、当前选中分组和选中分组 bounds 计算从 `WorkflowCanvas.tsx` 移入 `getCanvasGroupViewState`。
- `WorkflowCanvas.tsx` 只保留 helper 导入和 `useMemo` 接线。
- 继续复用现有 `getGroupBounds` 和 `getSelectedNodesBounds`，分组 bounds 计算语义保持不变。
- `WorkflowCanvas.tsx` 从约 3695 行降到约 3678 行。
- `canvas-group-view-helpers.ts` 当前约 41 行。
- 未移动任何 fetch 或 `/api/*` 请求主流程。
- 未修改 API route、provider / model mapping / request payload semantics。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API route。

验证结果：

- `rg -n "getCanvasGroupViewState|CanvasGroupView|getGroupBounds|getSelectedNodesBounds|selectedNodesBounds|groupViews|selectedGroupBounds" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-interactions\canvas-group-view-helpers.ts` 确认 group view state 实现位于新 helper，`WorkflowCanvas.tsx` 仅保留导入和接线。
- `rg -n "fetch\(|/api/|provider|workflow-agent|useWorkflowAgent|modelConfigId|NEXT_PUBLIC|historyService|assetService|set[A-Z]|applyCanvasStateChange|commitCanvasHistory" src\components\workflow\canvas-interactions\canvas-group-view-helpers.ts` 无匹配。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- 浏览器 DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260606-155755`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 10E。
- Phase 10E 建议继续只选一个剩余职责；优先拆不含 fetch / API / provider / Agent adapter 的纯前端 helper。若候选 helper 牵到请求主流程、history 语义或 selection / overlay / notice 行为，立即缩小范围。

### Phase 10E - Extract Image Edit Context State Helper

状态：complete

完成结果：

- 扩展 `src/components/workflow/image-edit-mode.ts`。
- 将 active redraw / expand / crop node ID 到 active image edit mode state 的输入组装移入 `getActiveImageEditModeStateFromIds`。
- 将 `WorkflowRedrawProvider` value 中的 active state 映射移入 `getImageEditContextState`。
- `WorkflowCanvas.tsx` 只保留 image edit helper 导入、`useMemo` 接线和原有 startRedraw / startExpand / startCrop 回调。
- startRedraw / startExpand / startCrop 的行为、依赖和引用保持原样；未移动任何开始裁剪 / 扩图 / 重绘的事件逻辑。
- `WorkflowCanvas.tsx` 从约 3678 行降到约 3673 行。
- `image-edit-mode.ts` 当前约 108 行。
- 未移动任何 fetch 或 `/api/*` 请求主流程。
- 未修改 API route、provider / model mapping / request payload semantics。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API route。

验证结果：

- `rg -n "getImageEditContextState|getActiveImageEditModeStateFromIds|redrawContextValue|WorkflowRedrawProvider|activeImageEditModeState" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\image-edit-mode.ts` 确认 active image edit context state helper 位于 `image-edit-mode.ts`，`WorkflowCanvas.tsx` 仅保留导入和接线。
- `rg -n "fetch\(|/api/|provider|workflow-agent|useWorkflowAgent|modelConfigId|NEXT_PUBLIC|historyService|assetService|set[A-Z]|applyCanvasStateChange|commitCanvasHistory" src\components\workflow\image-edit-mode.ts` 无匹配。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- 浏览器 DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260606-161510`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 10F。
- Phase 10F 建议继续只选一个剩余职责；优先拆不含 fetch / API / provider / Agent adapter 的纯前端 helper。若候选 helper 牵到请求主流程、history 语义或 selection / overlay / notice 行为，立即缩小范围。

### Phase 10F - Extract Redraw Result Position Helper

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-operations/redraw-result-position-helpers.ts`。
- 将 `REDRAW_RESULT_NODE_GAP` 和 `getRedrawResultNodePosition` 从 `WorkflowCanvas.tsx` 移入 redraw result position helper。
- `WorkflowCanvas.tsx` 不再直接导入 `redraw-command-executor`；只保留 `REDRAW_RESULT_NODE_GAP` / `getRedrawResultNodePosition` helper 导入和既有调用点。
- redraw 结果节点 gap 保持 `96` 不变。
- 结果节点位置仍复用 `buildRedrawCommandResultNodePosition`，定位语义保持不变。
- `WorkflowCanvas.tsx` 从约 3673 行降到约 3667 行。
- `redraw-result-position-helpers.ts` 当前约 8 行。
- 未移动任何 fetch 或 `/api/*` 请求主流程。
- 未修改 redraw executor 语义、request payload semantics 或结果节点创建行为。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API route。

验证结果：

- `rg -n "REDRAW_RESULT_NODE_GAP|getRedrawResultNodePosition|buildRedrawCommandResultNodePosition|resultNodeGap" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-operations\redraw-result-position-helpers.ts` 确认 redraw 结果节点定位实现位于新 helper，`WorkflowCanvas.tsx` 仅保留导入和调用点。
- `rg -n "fetch\(|/api/|provider|workflow-agent|useWorkflowAgent|modelConfigId|NEXT_PUBLIC|historyService|assetService|set[A-Z]|applyCanvasStateChange|commitCanvasHistory" src\components\workflow\canvas-operations\redraw-result-position-helpers.ts` 无匹配。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- 浏览器 DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260606-163853`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 10G。
- Phase 10G 建议候选：抽离 `runWorkflowCheck` 里的 workflow validation issue 到节点高亮映射 helper，只移动纯数组映射，不移动 `validateWorkflow` 调用、`setNodes`、notice 或任何 history 行为。

### Phase 10G - Extract Workflow Check Issue Mapping Helper

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-operations/workflow-check-helpers.ts`。
- 将 `runWorkflowCheck` 中 validation issues 到节点 `warning` / `ready` 状态的纯数组映射移入 `applyWorkflowValidationIssuesToNodes`。
- `WorkflowCanvas.tsx` 仍保留 `validateWorkflow(nodes, edges)` 调用。
- `WorkflowCanvas.tsx` 仍保留 `setNodes` 调度、通过提示和首个问题提示。
- issue 映射语义保持不变：带 `nodeId` 的 issue 标记对应节点为 `warning`，其他节点为 `ready`；无 `nodeId` 的全局 issue 不额外标记节点。
- `WorkflowCanvas.tsx` 从约 3667 行降到约 3659 行。
- `workflow-check-helpers.ts` 当前约 16 行。
- 未移动任何 fetch 或 `/api/*` 请求主流程。
- 未移动 `validateWorkflow` 调用、`setNodes`、notice 或 history 行为。
- 未修改 API route、provider / model mapping / request payload semantics。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API route。

验证结果：

- `rg -n "applyWorkflowValidationIssuesToNodes|validateWorkflow|setNodes|showNotice" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-operations\workflow-check-helpers.ts` 确认 issue 映射实现位于新 helper，`WorkflowCanvas.tsx` 仍保留验证调用、状态调度和 notice。
- `rg -n "validateWorkflow|setNodes|showNotice|history|fetch\(|/api/|provider|workflow-agent|useWorkflowAgent|modelConfigId|NEXT_PUBLIC|assetService|historyService|applyCanvasStateChange|commitCanvasHistory" src\components\workflow\canvas-operations\workflow-check-helpers.ts` 无匹配。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- 浏览器 DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260606-164929`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 10H。
- Phase 10H 建议候选：抽离 `runWorkflowCheck` 开头的运行目标判定 helper，只移动“选中 image 节点走 image generation / 选中带图片引用 text 节点走 Visual Reverse / 否则做 workflow check”的纯判断，不移动 `runImageGeneration`、`runVisualReverse`、`validateWorkflow`、`setNodes` 或 notice。

### Phase 10H - Extract Workflow Check Run Target Helper

状态：complete

完成结果：

- 扩展 `src/components/workflow/canvas-operations/workflow-check-helpers.ts`。
- 新增 `getWorkflowCheckRunTarget` 和 `WorkflowCheckRunTarget`，用于判断 `runWorkflowCheck` 应走 image generation、Visual Reverse 还是普通 workflow check。
- `WorkflowCanvas.tsx` 仍保留 `runImageGeneration` / `runVisualReverse` 调用和错误日志。
- `WorkflowCanvas.tsx` 仍保留 `validateWorkflow(nodes, edges)` 调用、`setNodes` 调度、通过提示和首个问题提示。
- 运行目标判定语义保持不变：选中 image 节点走 image generation；选中带 image reference 的 text 节点走 Visual Reverse；其他情况走 workflow check。
- `WorkflowCanvas.tsx` 从约 3659 行降到约 3655 行。
- `workflow-check-helpers.ts` 当前约 36 行。
- 未移动任何 fetch 或 `/api/*` 请求主流程。
- 未移动 `runImageGeneration`、`runVisualReverse`、`validateWorkflow`、`setNodes`、notice 或 history 行为。
- 未修改 API route、provider / model mapping / request payload semantics。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API route。

验证结果：

- `rg -n "getWorkflowCheckRunTarget|applyWorkflowValidationIssuesToNodes|runImageGeneration|runVisualReverse|validateWorkflow|setNodes|showNotice" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-operations\workflow-check-helpers.ts` 确认运行目标判定和 issue 映射位于 helper，runner 调用、验证调用、状态调度和 notice 仍在 `WorkflowCanvas.tsx`。
- `rg -n "runImageGeneration|runVisualReverse|validateWorkflow|setNodes|showNotice|history|fetch\(|/api/|provider|workflow-agent|modelConfigId|assetService|historyService|applyCanvasStateChange|commitCanvasHistory" src\components\workflow\canvas-operations\workflow-check-helpers.ts` 无匹配。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- 浏览器 DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260606-172117`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 10I。
- Phase 10I 建议候选：抽离 `sendImageNodeToCanvas` 里的 image artifact ID / label / metadata 构建 helper，只移动纯对象构建，不移动图片稳定化、节点创建、history commit、selection、notice 或 asset storage。

### Phase 10I - Extract Send Image To Canvas Payload Helpers

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-operations/send-image-to-canvas-helpers.ts`。
- 将 `sendImageNodeToCanvas` 中可发送图片源读取、image artifact ID / label / metadata 构建和 image params 合并移入 helper。
- `WorkflowCanvas.tsx` 仍保留图片源稳定化、`createWorkflowNode` 节点创建、object URL tracking、history commit、selection 和 notice。
- artifact ID 语义保持不变：优先使用当前 source artifact ID，其次使用稳定源 artifact ID，否则使用新节点 fallback artifact ID。
- artifact label、metadata、createdAt、sourceNodeId、sourceOutputId、url、width / height 和 image params 合并语义保持不变。
- `WorkflowCanvas.tsx` 从约 3655 行降到约 3627 行。
- `send-image-to-canvas-helpers.ts` 当前约 84 行。
- 未移动任何 fetch 或 `/api/*` 请求主流程。
- 未移动图片稳定化、节点创建、asset storage、history commit、selection、notice 或 object URL tracking。
- 未修改 API route、provider / model mapping / request payload semantics。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API route。

验证结果：

- `rg -n "getSendImageToCanvasSource|buildSendImageToCanvasImagePayload|sendImageSource|trackAssetObjectUrl|applyCanvasStateChange|showNotice" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-operations\send-image-to-canvas-helpers.ts` 确认 payload helper 位于新文件，副作用接线仍在 `WorkflowCanvas.tsx`。
- `rg -n "fetch\(|/api/|provider|workflow-agent|useWorkflowAgent|modelConfigId|NEXT_PUBLIC|historyService|assetService|set[A-Z]|applyCanvasStateChange|commitCanvasHistory" src\components\workflow\canvas-operations\send-image-to-canvas-helpers.ts` 无匹配。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- 浏览器 DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260606-174203`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 10J。
- Phase 10J 建议候选：继续同一区域，抽离 `insertMediaNodeToCanvas` 中纯 image artifact / params 构建 helper；若牵到 asset upload/storage、history commit、selection 或 notice，则只拆纯对象构建，其他行为留在 `WorkflowCanvas.tsx`。

### Phase 10J - Extract Insert Media Node Payload Helper

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-operations/insert-media-node-helpers.ts`。
- 将 `insertMediaNodeToCanvas` 中 `MediaInsertPayload` 到 image node data / image params 的纯映射移入 helper。
- `WorkflowCanvas.tsx` 仍保留非图片媒体拦截、节点位置计算、`createWorkflowNode` 节点创建、object URL tracking、history commit、selection、notice 和视口居中。
- image node data 语义保持不变：`status` 仍为 `ready`，`sourceType`、`sourceId`、`thumbnailUrl` 仍来自 payload。
- image params 语义保持不变：`sourceKind`、`sourceId`、`sourceLabel`、`sourcePrompt`、`sourceModelName`、`sourceImageUrl`、`sourceImageName`、`sourceImageWidth`、`sourceImageHeight` 仍按原逻辑写入。
- `WorkflowCanvas.tsx` 从约 3627 行降到约 3610 行。
- `insert-media-node-helpers.ts` 当前约 31 行。
- 未移动任何 fetch 或 `/api/*` 请求主流程。
- 未移动 asset upload/storage、节点创建、history commit、selection、notice、object URL tracking 或视口居中。
- 未修改 API route、provider / model mapping / request payload semantics。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API route。

验证结果：

- `rg -n "buildInsertMediaImageNodeData|insertMediaNodeToCanvas|trackAssetObjectUrl|applyCanvasStateChange|showNotice|requestAnimationFrame|setCenter" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-operations\insert-media-node-helpers.ts` 确认 payload helper 位于新文件，副作用接线仍在 `WorkflowCanvas.tsx`。
- `rg -n "fetch\(|/api/|provider|workflow-agent|useWorkflowAgent|modelConfigId|NEXT_PUBLIC|historyService|assetService|set[A-Z]|applyCanvasStateChange|commitCanvasHistory|trackAssetObjectUrl|showNotice" src\components\workflow\canvas-operations\insert-media-node-helpers.ts` 无匹配。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- 浏览器 DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260606-180402`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 10K。
- Phase 10K 建议候选：继续同一区域，评估 Codex / generated image 落画布入口中的纯 image node data / params / artifact 构建；若牵到 fetch / API、asset upload/storage、history commit、selection 或 notice，则只拆纯对象构建，其他行为留在 `WorkflowCanvas.tsx`。

### Phase 10K - Extract Codex Generated Image Payload Helper

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-operations/codex-generated-image-payload-helpers.ts`。
- 将 `insertCodexGeneratedImageToCanvas` 中 Codex sidecar 生成图落画布的 image artifact、node data、image params 和 run history payload 构建移入 helper。
- `WorkflowCanvas.tsx` 仍保留图片加载、图片尺寸读取、稳定化上传、asset fallback、节点创建、edge 构建、historyService 写入、history commit、selection、notice、诊断日志和视口居中。
- Codex sidecar 生成图 artifact ID、storage、metadata、caption、runId、image width / height、source node metadata、node status、params、history entry 和 output artifacts 语义保持不变。
- `WorkflowCanvas.tsx` 从约 3610 行降到约 3554 行。
- `codex-generated-image-payload-helpers.ts` 当前约 124 行。
- 未移动任何 fetch 或 `/api/*` 请求主流程。
- 未移动 asset upload/storage、historyService 写入、edge 构建、history commit、selection、notice、诊断日志或视口居中。
- 未修改 API route、provider / model mapping / request payload semantics。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API route。

验证结果：

- `rg -n "buildCodexGeneratedImageCanvasPayload|insertCodexGeneratedImageToCanvas|historyService|applyCanvasStateChange|showNotice|logCodexDiagnosticDuration|setCenter" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-operations\codex-generated-image-payload-helpers.ts` 确认 payload helper 位于新文件，副作用接线仍在 `WorkflowCanvas.tsx`。
- `rg -n "fetch\(|/api/|provider|workflow-agent|useWorkflowAgent|modelConfigId|NEXT_PUBLIC|historyService|assetService|set[A-Z]|applyCanvasStateChange|commitCanvasHistory|trackAssetObjectUrl|showNotice|createHistoryItem" src\components\workflow\canvas-operations\codex-generated-image-payload-helpers.ts` 无匹配。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- 浏览器 DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260606-182406`，保留最近两个保存点。

下一步：

- 等 Min 确认后进入 Phase 10L。
- Phase 10L 建议候选：继续同一区域，评估 `runCodexApiImageGeneration` 中 API 出图结果的纯 artifact / result / next node payload 构建；若牵到 fetch / API、asset upload/storage、history commit、selection 或 notice，则只拆纯对象构建，其他行为留在 `WorkflowCanvas.tsx`。

### Phase 10L - Extract Codex API Image Result Payload Helper

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-operations/codex-api-image-payload-helpers.ts`。
- 将 `runCodexApiImageGeneration` 中 Codex API 出图的单张 generated result / artifact 构建移入 `buildCodexApiImageGeneratedResult`。
- 将 Codex API 出图 placeholder success node、image params、node history 和 output artifacts payload 构建移入 `buildCodexApiImageCanvasPayload`。
- `WorkflowCanvas.tsx` 仍保留 `/api/ai/image` 请求、参考图解析、图片尺寸读取、图片稳定化上传、asset fallback、historyService 写入、history commit、selection、notice、诊断日志和视口居中。
- Codex API 出图 artifact ID、storage、metadata、apiImageMode、batchIndex / batchCount、node status、params、history entry 和 output artifacts 语义保持不变。
- `WorkflowCanvas.tsx` 从约 3554 行降到约 3488 行。
- `codex-api-image-payload-helpers.ts` 当前约 151 行。
- 未移动任何 fetch 或 `/api/*` 请求主流程。
- 未移动 reference image resolve、asset upload/storage、historyService 写入、history commit、selection、notice、诊断日志或视口居中。
- 未修改 API route、provider / model mapping / request payload semantics。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API route。

验证结果：

- `rg -n "fetch\(|/api/|provider|workflow-agent|useWorkflowAgent|modelConfigId|NEXT_PUBLIC|historyService|assetService|set[A-Z]|applyCanvasStateChange|commitCanvasHistory|trackAssetObjectUrl|showNotice|createHistoryItem" src\components\workflow\canvas-operations\codex-api-image-payload-helpers.ts` 无匹配。
- `rg -n "/api/ai/image" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-operations\codex-api-image-payload-helpers.ts` 确认 `/api/ai/image` fetch 仍在 `WorkflowCanvas.tsx`。
- `rg -n "buildCodexApiImageGeneratedResult|buildCodexApiImageCanvasPayload|uploadWorkflowStableImageSource|storeWorkflowImageUrl|historyService\.createHistoryItem|applyCanvasStateChange|showNotice|setCenter" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-operations\codex-api-image-payload-helpers.ts` 确认 payload helper 位于新文件，副作用接线仍在 `WorkflowCanvas.tsx`。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- Playwright DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260606-183625`，保留最近两个保存点。

下一步：

- 等 Min 确认或继续授权后进入 Phase 10M。
- Phase 10M 建议候选：重新审计 `WorkflowCanvas.tsx` 剩余可拆点，按 Min 的偏好把多个低风险小 helper 合并处理；优先只拆不含 fetch / API / provider / Agent / history commit / selection / overlay / notice 的纯前端 helper。

### Phase 10M - Extract Visual Reverse Payload Helpers

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-operations/visual-reverse-payload-helpers.ts`。
- 将 `runVisualReverse` 中无上游图片 warning node patch 移入 `buildVisualReverseWarningNode`。
- 将 Visual Reverse running node patch 移入 `buildVisualReverseRunningNode`。
- 将 Visual Reverse text artifact 构建移入 `buildVisualReverseTextArtifact`。
- 将 Visual Reverse success node patch 移入 `buildVisualReverseSuccessNode`。
- 将 Visual Reverse failure node patch 移入 `buildVisualReverseFailureNode`。
- `WorkflowCanvas.tsx` 仍保留 Visual Reverse 输入收集、`/api/ai/reason` 请求、模型 ID / config ID 解析、`setNodes` 调用、notice、错误归一化和错误抛出。
- Visual Reverse text artifact ID、node status、params、history entry、outputs、error code 和返回 artifactIds 语义保持不变。
- `WorkflowCanvas.tsx` 从约 3488 行降到约 3420 行。
- `visual-reverse-payload-helpers.ts` 当前约 146 行。
- 未移动任何 fetch 或 `/api/*` 请求主流程。
- 未移动模型解析、`setNodes`、notice、错误归一化或错误抛出。
- 未修改 API route、provider / model mapping / request payload semantics。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API route。

验证结果：

- `rg -n "fetch\(|/api/|provider|workflow-agent|useWorkflowAgent|modelConfigId|NEXT_PUBLIC|historyService|assetService|set[A-Z]|applyCanvasStateChange|commitCanvasHistory|trackAssetObjectUrl|showNotice|createHistoryItem" src\components\workflow\canvas-operations\visual-reverse-payload-helpers.ts` 无匹配。
- `rg -n "/api/ai/reason" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-operations\visual-reverse-payload-helpers.ts` 确认 `/api/ai/reason` fetch 仍在 `WorkflowCanvas.tsx`。
- `rg -n "buildVisualReverseWarningNode|buildVisualReverseRunningNode|buildVisualReverseSuccessNode|buildVisualReverseFailureNode|showNotice|setNodes" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-operations\visual-reverse-payload-helpers.ts` 确认 payload helper 位于新文件，`setNodes` / notice 仍在 `WorkflowCanvas.tsx`。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- Playwright DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260606-185446`，保留最近两个保存点。

下一步：

- 等 Min 确认或继续授权后进入 Phase 10N。
- Phase 10N 建议候选：评估详情页单屏生成和长图拼接中的纯 result / failure node payload 构建；若牵到 fetch、`commitGeneratedImageResult`、history commit、selection 或 notice，则只拆纯节点 patch，执行和副作用仍留在 `WorkflowCanvas.tsx`。

### Phase 10N - Extract Detail Page Result Payload Helpers

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-operations/detail-page-result-payload-helpers.ts`。
- 将详情页单屏生成 running node patch 移入 `buildDetailPageScreenRunningNode`。
- 将详情页单屏生成 failure node patch 移入 `buildDetailPageScreenFailureNode`。
- 将详情页长图拼接 running node patch 移入 `buildDetailPageStitchRunningNode`。
- 将详情页长图拼接 failure node patch 移入 `buildDetailPageStitchFailureNode`。
- `WorkflowCanvas.tsx` 仍保留详情页产品图 / 上游图收集、`/api/generate-screen` 请求、`/api/workflow/long-image-stitch` 请求、`commitGeneratedImageResult`、`setNodes` 调度、notice、错误归一化和错误抛出。
- 详情页单屏生成 / 长图拼接的 node status、runningStartedAt、canCancelGeneration、history entry、error code 和提示文案语义保持不变。
- `WorkflowCanvas.tsx` 从约 3420 行降到约 3368 行。
- `detail-page-result-payload-helpers.ts` 当前约 129 行。
- 未移动任何 fetch 或 `/api/*` 请求主流程。
- 未移动 `commitGeneratedImageResult`、参考图解析、`setNodes`、notice、错误归一化或错误抛出。
- 未修改 API route、provider / model mapping / request payload semantics。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API route。

验证结果：

- `rg -n "fetch\(|/api/|provider|workflow-agent|useWorkflowAgent|modelConfigId|NEXT_PUBLIC|historyService|assetService|set[A-Z]|applyCanvasStateChange|commitCanvasHistory|trackAssetObjectUrl|showNotice|createHistoryItem" src\components\workflow\canvas-operations\detail-page-result-payload-helpers.ts` 无匹配。
- `rg -n "/api/generate-screen|/api/workflow/long-image-stitch|commitGeneratedImageResult|buildDetailPageScreenRunningNode|buildDetailPageScreenFailureNode|buildDetailPageStitchRunningNode|buildDetailPageStitchFailureNode|setNodes|showNotice" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-operations\detail-page-result-payload-helpers.ts` 确认 payload helper 位于新文件，fetch / commit / `setNodes` / notice 仍在 `WorkflowCanvas.tsx`。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- Playwright DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260606-190736`，保留最近两个保存点。

下一步：

- 等 Min 确认或继续授权后进入 Phase 10O。
- Phase 10O 建议候选：重新审计 `WorkflowCanvas.tsx` 剩余 3000+ 行，优先把仍然不含 fetch / API payload / provider / Agent / history commit / selection / overlay / notice 的纯前端 helper 打包处理。
- 如果剩余候选开始牵到 fetch、API payload、`commitGeneratedImageResult`、history commit、selection、notice 或 overlay，就不要继续做几行小拆，改为规划单独的大功能 runner phase。

### Phase 10O - Extract Detail Page Input Collection Helpers

状态：complete

完成结果：

- 在 `src/components/workflow/canvas-operations/detail-page-generation-helpers.ts` 中新增 `collectDetailPageScreenImageInputs`。
- 在 `src/components/workflow/canvas-operations/detail-page-generation-helpers.ts` 中新增 `collectDetailPageStitchImageInputs`。
- 将详情页单屏生成的产品图 URL 收集、模板预置引用图合并、poster 图追加和 inputArtifactIds 读取移入 helper。
- 将详情页长图拼接的上游连线排序、上游图片 URL 收集和 inputArtifactIds 读取移入 helper。
- `WorkflowCanvas.tsx` 仍保留 `/api/generate-screen` 请求、`/api/workflow/long-image-stitch` 请求、`commitGeneratedImageResult`、`setNodes` 调度、notice、错误归一化和错误抛出。
- 单屏生成 reference image 去重 / poster 追加顺序、长图拼接上游排序、inputArtifactIds 和错误提示触发条件保持不变。
- `WorkflowCanvas.tsx` 从约 3368 行降到约 3352 行。
- `detail-page-generation-helpers.ts` 从约 96 行增至约 157 行。
- 未移动任何 fetch 或 `/api/*` 请求主流程。
- 未移动 API request body 构建、`commitGeneratedImageResult`、参考图解析、`setNodes`、notice、错误归一化或错误抛出。
- 未修改 API route、provider / model mapping / request payload semantics。
- 未修改 history / undo / redo、selection、overlay、notice 行为。
- 未触碰 Agent / provider / API route。

验证结果：

- `rg -n "fetch\(|/api/|provider|workflow-agent|useWorkflowAgent|modelConfigId|NEXT_PUBLIC|historyService|assetService|set[A-Z]|applyCanvasStateChange|commitCanvasHistory|trackAssetObjectUrl|showNotice|createHistoryItem" src\components\workflow\canvas-operations\detail-page-generation-helpers.ts` 无匹配。
- `rg -n "collectDetailPageScreenImageInputs|collectDetailPageStitchImageInputs|/api/generate-screen|/api/workflow/long-image-stitch|commitGeneratedImageResult|setNodes|showNotice" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-operations\detail-page-generation-helpers.ts` 确认输入收集 helper 位于 helper 文件，fetch / commit / `setNodes` / notice 仍在 `WorkflowCanvas.tsx`。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- Playwright DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260606-192505`，保留最近两个保存点。

下一步：

- 等 Min 确认或继续授权后进入 Phase 10P。
- Phase 10P 建议候选：先判断是否继续挖小 helper；如果剩余小块主要牵到 Agent / API / provider / fetch / selection / notice，就停止小拆，转为规划详情页生成 / 拼接 runner 边界。
- 如果要移动 fetch、API payload、`commitGeneratedImageResult`、history commit、selection、notice 或 overlay，必须作为高风险单独 phase 处理，并做浏览器烟测。

### Phase 10P - Extract Detail Page Generation Runner

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-operations/use-detail-page-generation-runner.ts`。
- 将 `runDetailPageScreenGeneration` 从 `WorkflowCanvas.tsx` 移入 `useDetailPageGenerationRunner`。
- 将 `runLongImageStitch` 从 `WorkflowCanvas.tsx` 移入 `useDetailPageGenerationRunner`。
- 详情页单屏生成和长图拼接的 `/api/generate-screen`、`/api/workflow/long-image-stitch` fetch 主流程已迁入专属 operation runner。
- `WorkflowCanvas.tsx` 只保留 `useDetailPageGenerationRunner` 接线，继续传入 `nodes`、`edges`、`setNodes`、`showNotice`、`commitGeneratedImageResult`、`getImageUrlFromCanvasNode`、错误归一化和模型图片 URL 解析。
- 请求路径、请求体字段、响应解析、错误文案、notice 文案、`commitGeneratedImageResult` 入参和返回给 Agent / image generation runner 的结果结构保持不变。
- `getImageUrlFromCanvasNode` 暂时留在 `WorkflowCanvas.tsx`，作为回调传入新 hook，避免本阶段引入 Agent adapter 方向的额外耦合迁移。
- `WorkflowCanvas.tsx` 从约 3352 行降到约 3127 行。
- `use-detail-page-generation-runner.ts` 当前约 304 行。
- 未修改任何 API route。
- 未修改 provider / model mapping / request payload semantics。
- 未修改 history / undo / redo、selection、overlay、notice 行为语义。
- 未触碰 Agent / provider / API route。

验证结果：

- `rg -n "/api/generate-screen|/api/workflow/long-image-stitch" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-operations\use-detail-page-generation-runner.ts` 确认两个详情页 fetch 只在新 runner hook 中。
- `rg -n "useDetailPageGenerationRunner|commitGeneratedImageResult|getImageUrlFromCanvasNode|runDetailPageScreenGeneration|runLongImageStitch" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-operations\use-detail-page-generation-runner.ts` 确认 `WorkflowCanvas.tsx` 只保留 hook 接线和回调传入。
- `rg -n "collectDetailPageScreenImageInputs|collectDetailPageStitchImageInputs|readDetailPageScreenConfig|buildDetailPageScreenRunningNode|buildDetailPageScreenFailureNode|buildDetailPageStitchRunningNode|buildDetailPageStitchFailureNode" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-operations\use-detail-page-generation-runner.ts` 确认详情页输入收集、配置读取和 running / failure payload 构建只在新 runner hook 中使用。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- Playwright DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260606-193727`，保留最近两个保存点。

下一步：

- 等 Min 确认或继续授权后进入 Phase 10Q。
- Phase 10Q 建议候选：重新审计 `WorkflowCanvas.tsx` 剩余约 3100 行，优先找还成块的 operation / UI 状态链路；如果是小纯 helper 可以打包拆，如果牵到 API payload、history commit、selection、notice 或 overlay，就继续作为单独大功能 phase。

### Phase 10Q - Extract Visual Reverse Runner

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-operations/use-visual-reverse-runner.ts`。
- 将 `runVisualReverse` 从 `WorkflowCanvas.tsx` 移入 `useVisualReverseRunner`。
- Visual Reverse 的 `/api/ai/reason` 前端 fetch 主流程已迁入专属 operation runner。
- `WorkflowCanvas.tsx` 只保留 `useVisualReverseRunner` 接线，继续传入 `nodes`、`edges`、`setNodes`、`showNotice`、reasoning model resolver、错误归一化和模型图片 URL 解析。
- 请求路径、请求体字段、响应兼容处理、错误文案、notice 文案、text artifact / node patch 和返回给 Agent / workflow check 的结果结构保持不变。
- `WorkflowCanvas.tsx` 从约 3127 行降到约 3003 行。
- `use-visual-reverse-runner.ts` 当前约 176 行。
- 未修改任何 API route。
- 未修改 provider / model mapping / request payload semantics。
- 未修改 history / undo / redo、selection、overlay、notice 行为语义。
- 未触碰 Agent / provider / API route。

验证结果：

- `rg -n "/api/ai/reason|collectVisualReverseImageInputs|buildVisualReverse|useVisualReverseRunner|runVisualReverse|WorkflowTextParams" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-operations\use-visual-reverse-runner.ts` 确认 `/api/ai/reason`、输入收集、payload 构建和 `WorkflowTextParams` 只在新 runner hook 中，`WorkflowCanvas.tsx` 只保留 hook 接线。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- Playwright DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260606-195244`，保留最近两个保存点。

下一步：

- 等 Min 确认或继续授权后进入 Phase 10R。
- Phase 10R 建议候选：重新审计剩余 Codex sidecar 结果导入、Codex API 出图、发送图片到画布 / 插入媒体节点等链路；如果继续移动 fetch 或 asset/history/selection/notice 组合链路，就按高风险单独 phase 处理并继续跑完整验证与浏览器 smoke。

### Phase 10R - Extract Canvas Image Insert Actions

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-operations/use-canvas-image-insert-actions.ts`。
- 将 `sendImageNodeToCanvas` 从 `WorkflowCanvas.tsx` 移入 `useCanvasImageInsertActions`。
- 将 `insertMediaNodeToCanvas` 从 `WorkflowCanvas.tsx` 移入 `useCanvasImageInsertActions`。
- `WorkflowCanvas.tsx` 只保留 `useCanvasImageInsertActions` 接线，继续传入 `nodesRef`、snapshot / history commit、菜单清理、viewport、notice、稳定图片源和 object URL tracking。
- 发送图片到画布的稳定源解析、结果节点位置、image artifact / params、history label、selection 和 notice 文案保持不变。
- 插入媒体图片节点的媒体类型限制、节点数据、history label、selection、notice、菜单清理和视口居中保持不变。
- 同步更新 `scripts/verify-canvas-image-source-stability.mjs`，让稳定图片源验证脚本检查新 hook 中的 `sendImageNodeToCanvas`，并确认 `WorkflowCanvas.tsx` 已接线。
- `WorkflowCanvas.tsx` 从约 3003 行降到约 2898 行。
- `use-canvas-image-insert-actions.ts` 当前约 196 行。
- 未修改任何 API route。
- 未修改 provider / model mapping / request payload semantics。
- 未修改 history / undo / redo、selection、overlay、notice 行为语义。
- 未触碰 Agent / provider / API route。

验证结果：

- `rg -n "useCanvasImageInsertActions|sendImageNodeToCanvas|insertMediaNodeToCanvas|verify-canvas-image-source-stability" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-operations\use-canvas-image-insert-actions.ts scripts\verify-canvas-image-source-stability.mjs` 确认 action 实现位于新 hook，`WorkflowCanvas.tsx` 只保留接线，验证脚本已同步新边界。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- Playwright DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260606-200452`，保留最近两个保存点。

下一步：

- 等 Min 确认或继续授权后进入 Phase 10S。
- Phase 10S 建议候选：重新审计剩余 Codex sidecar 结果导入和 Codex API 出图链路；这两条都牵到 fetch、asset/history/selection/notice 组合行为，建议继续拆单独大功能 phase，不和其他小 helper 混在一起。

### Phase 10S - Extract Codex Generated Image Insert Actions

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-operations/use-codex-generated-image-insert-actions.ts`。
- 将 `loadCodexGeneratedImage` 从 `WorkflowCanvas.tsx` 移入 Codex 生成图插入 hook。
- 将 `insertCodexGeneratedImageToCanvas` 从 `WorkflowCanvas.tsx` 移入 `useCodexGeneratedImageInsertActions`。
- Codex sidecar 生成图结果导入的 `/api/codex-sidecar/image` 前端 fetch、data URL 转 blob、稳定图片源上传、workflow asset fallback、placeholder 替换、可选源图连线、historyService 写入、history commit、selection、notice 和视口居中已迁入专属 operation action hook。
- `WorkflowCanvas.tsx` 只保留 `useCodexGeneratedImageInsertActions` 接线，继续传入当前画布 ID、project/workflow ID refs、snapshot / history commit、pending reference refs、history panel refresh、viewport、notice 和 object URL tracking。
- `/api/codex-sidecar/image` 请求路径、请求体字段、响应图片校验、默认文件名、错误文案、history item 字段、节点 selection、notice 文案和居中 zoom clamp 保持不变。
- `WorkflowCanvas.tsx` 从约 2898 行降到约 2712 行。
- `use-codex-generated-image-insert-actions.ts` 当前约 308 行。
- 未修改任何 API route。
- 未修改 provider / model mapping / request payload semantics。
- 未修改 history / undo / redo、selection、overlay、notice 行为语义。
- 未触碰 Agent / provider / API route。

验证结果：

- `rg -n "/api/codex-sidecar/image|useCodexGeneratedImageInsertActions|insertCodexGeneratedImageToCanvas|loadCodexGeneratedImage|buildCodexGeneratedImageCanvasPayload|isFinalCodexCanvasImageEvent" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-operations\use-codex-generated-image-insert-actions.ts` 确认 Codex sidecar 结果导入实现位于新 hook，`WorkflowCanvas.tsx` 只保留 hook 接线。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- Playwright DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260606-202226`，保留最近两个保存点。

下一步：

- 等 Min 确认或继续授权后进入 Phase 10T。
- Phase 10T 建议候选：继续审计剩余 Codex API 出图链路；这条还牵到 `/api/ai/image` fetch、参考图解析、稳定图片源、historyService、history commit、selection、notice 和视口居中，建议作为单独大功能 phase，不和小 helper 混拆。

### Phase 10T - Extract Codex API Image Generation Runner

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-operations/use-codex-api-image-generation-runner.ts`。
- 将 `runCodexApiImageGeneration` 从 `WorkflowCanvas.tsx` 移入 `useCodexApiImageGenerationRunner`。
- Codex API 出图的 `/api/ai/image` 前端 fetch、参考图解析、结果 URL 去重、远程结果图片尺寸读取、稳定图片源上传、workflow asset fallback、placeholder success patch、historyService 写入、history commit、selection、notice、失败恢复和视口居中已迁入专属 operation runner。
- `WorkflowCanvas.tsx` 只保留 `useCodexApiImageGenerationRunner` 接线，继续传入 snapshot / history commit、history panel refresh、model resolver、cancel/error helpers、viewport、notice 和 object URL tracking。
- `/api/ai/image` 请求路径、请求体字段、响应解析、默认模型、ratio / resolution / quality / count 解析、history item 字段、错误文案、取消语义、notice 文案和居中 zoom clamp 保持不变。
- `WorkflowCanvas.tsx` 从约 2712 行降到约 2426 行。
- `use-codex-api-image-generation-runner.ts` 当前约 393 行。
- 未修改任何 API route。
- 未修改 provider / model mapping / request payload semantics。
- 未修改 history / undo / redo、selection、overlay、notice 行为语义。
- 未触碰 Agent / provider / API route。

验证结果：

- `rg -n "runCodexApiImageGeneration|/api/ai/image|buildCodexApiImageCanvasPayload|buildCodexApiImageGeneratedResult|getImageCountForRequest|uploadWorkflowStableImageSource|StableWorkflowImageUploadResult|storeWorkflowImageUrl|createWorkflowAssetObjectUrl|historyService" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-operations\use-codex-api-image-generation-runner.ts` 确认 Codex API 出图实现位于新 hook，`WorkflowCanvas.tsx` 只保留 hook 接线和仍需保留的其他 historyService 使用点。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- Playwright DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260606-203731`，保留最近两个保存点。

下一步：

- 等 Min 确认或继续授权后进入 Phase 10U。
- Phase 10U 建议候选：重新审计剩余 `WorkflowCanvas.tsx` 约 2400 行，优先选一个非 Agent、非 provider、非 API route 的 canvas action 或纯 helper；如果仍牵到 history / selection / notice / overlay，就继续单独成 Phase。

### Phase 10U - Extract Canvas Asset Creation Dialog Actions

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-panels/use-canvas-asset-creation-dialog.ts`。
- 将 `assetCreationDialog`、`assetCreationGroup`、`assetCreationSaving` 从 `WorkflowCanvas.tsx` 移入 `useCanvasAssetCreationDialog`。
- 将 `openCanvasAssetCreationDialog`、`closeCanvasAssetCreationDialog`、`confirmCanvasAssetCreation` 从 `WorkflowCanvas.tsx` 移入 `useCanvasAssetCreationDialog`。
- 将 `resolveCanvasAssetSourceForWrite` 从 `WorkflowCanvas.tsx` 移入新 hook，继续保持 blob source 通过 workflow asset / fetch fallback 转 data URL 后写入资产。
- 将资产创建弹窗统计 `assetCreationStats` 移入新 hook，复用既有 `buildAddCanvasAssetsDialogStats` helper。
- `WorkflowCanvas.tsx` 只保留 `useCanvasAssetCreationDialog` 接线和 `AddCanvasAssetsDialog` JSX。
- 候选节点收集、历史项 fallback、重复资产引用过滤、资产创建、`"创建资产"` history label、assets 面板刷新、保存中禁止关闭和 notice 文案保持不变。
- `WorkflowCanvas.tsx` 从约 2426 行降到约 2241 行。
- `use-canvas-asset-creation-dialog.ts` 当前约 271 行。
- 未修改任何 API route。
- 未修改 provider / model mapping / request payload semantics。
- 未修改 history / undo / redo、selection、overlay、notice 行为语义。
- 未触碰 Agent / provider / API route。

验证结果：

- `rg -n "resolveCanvasAssetSourceForWrite|buildAddCanvasAssetsDialogStats|AddCanvasAssetsDialogCandidate|AddCanvasAssetsDialogState|getCanvasAssetCandidateNodes|extractCanvasAssetSourceFromHistory|extractCanvasAssetSourceFromNode|detectDuplicateCanvasAssetRefs|buildSavedFromCanvasAssetPayload|addCanvasAssetRefs|CanvasAssetGroup|CanvasAssetSource|HistoryItem|ASSET_HISTORY_PAGE_LIMIT|historyService|blobToDataUrl|getWorkflowAsset" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-panels\use-canvas-asset-creation-dialog.ts` 确认资产创建实现位于新 hook，`WorkflowCanvas.tsx` 只保留历史项动作命名和弹窗接线。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- Playwright DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260606-205615`，保留最近两个保存点。

下一步：

- 等 Min 确认或继续授权后进入 Phase 10V。
- Phase 10V 建议候选：重新审计剩余 `WorkflowCanvas.tsx` 约 2240 行，优先找不触碰 Agent / provider / API route 的壳子动作；如果候选牵到 history / selection / notice / overlay，就继续单独成 Phase 并跑完整验证。

### Phase 10V - Extract Image Edit Mode Actions

状态：complete

完成结果：

- 新增 `src/components/workflow/canvas-operations/use-image-edit-mode-actions.ts`。
- 将 `activeRedrawNodeId`、`activeExpandNodeId`、`activeCropNodeId` 状态从 `WorkflowCanvas.tsx` 移入 `useImageEditModeActions`。
- 将 Redraw / Expand / Crop 三个图片编辑模式启动入口移入 `useImageEditModeActions`。
- 将 active image edit mode state、`WorkflowRedrawProvider` value 组装和三段选区变化自动退出 effect 移入新 hook。
- `WorkflowCanvas.tsx` 只保留 `useImageEditModeActions` 接线、active id 使用点，以及传给既有 image runner 的 active id setter。
- 缺少源图 notice 文案、selection/menu/modal 清理、active id 切换和自动退出 `setTimeout(0)` 时序保持不变。
- `WorkflowCanvas.tsx` 从约 2241 行降到约 2118 行。
- `use-image-edit-mode-actions.ts` 当前约 157 行。
- 未修改任何 API route。
- 未修改 provider / model mapping / request payload semantics。
- 未修改 history / undo / redo、selection、overlay、notice 行为语义。
- 未触碰 Agent / provider / API route。

验证结果：

- `rg -n "getActiveImageEditNodeIds|getActiveImageEditModeStateFromIds|getImageEditContextState|shouldClearActiveImageEditNode|startImageRedraw|startImageExpand|startImageCrop|useImageEditModeActions|activeRedrawNodeId|activeExpandNodeId|activeCropNodeId" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-operations\use-image-edit-mode-actions.ts` 确认编辑模式入口实现位于新 hook，`WorkflowCanvas.tsx` 只保留接线和 active id 使用点。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- Playwright DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功；console error 为 0。

项目保存：

- 已创建 `.codex-runlogs/project-saves/20260606-211815`，保留最近两个保存点。

下一步：

- 等 Min 确认或继续授权后进入 Phase 10W。
- Phase 10W 建议候选：重新审计剩余 `WorkflowCanvas.tsx` 约 2120 行，优先找不碰 Agent / provider / API route 的壳子动作；可以考虑 workflow check / pane click / image focus 这些剩余入口，但凡牵到 selection / notice / Agent attachment 匹配，就继续单独成 Phase。

### Phase 10W - Extract Workflow Check Actions

状态：complete

完成结果：
- 新增 `src/components/workflow/canvas-operations/use-workflow-check-actions.ts`。
- 将 `runWorkflowCheck` 从 `WorkflowCanvas.tsx` 迁入 `useWorkflowCheckActions`。
- 同步更新 `scripts/verify-workflow-canvas-executor-boundaries.mjs` 中图片编辑事件区间的结束锚点，避免验证脚本继续依赖旧的 `runWorkflowCheck` 内联实现。
- workflow check 的运行目标判定、现有 `runImageGeneration` / `runVisualReverse` 调用、`validateWorkflow`、节点 warning / ready 映射和 notice 文案已进入专属 operation action hook。
- `WorkflowCanvas.tsx` 只保留 `useWorkflowCheckActions` 接线和 `PromptPanelAnchor` 的 `onRunCheck` 传入点。
- 选中 image 节点时触发现有生图 runner、选中 text+image ref 节点时触发现有 Visual Reverse runner、其他情况运行 `validateWorkflow` 的分支保持不变。
- console warning key、运行前检查通过 notice 文案、首个 issue notice 文案和节点 warning / ready 映射保持不变。
- `WorkflowCanvas.tsx` 从约 2118 行降到约 2098 行。
- `use-workflow-check-actions.ts` 当前约 55 行。
- 未修改任何 API route。
- 未修改 provider / model mapping / request payload semantics。
- 未修改 history / undo / redo、selection、overlay、notice 行为语义。
- 未触碰 Agent / provider / API route。

验证结果：
- `rg -n "useWorkflowCheckActions|runWorkflowCheck|validateWorkflow|applyWorkflowValidationIssuesToNodes|getWorkflowCheckRunTarget" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-operations\use-workflow-check-actions.ts src\components\workflow\canvas-operations\workflow-check-helpers.ts` 确认 workflow check 实现位于新 hook，`WorkflowCanvas.tsx` 只保留 hook 接线和 `onRunCheck` 使用点。
- `node -e "const fs=require('fs'); const s=fs.readFileSync('src/components/workflow/canvas-operations/use-workflow-check-actions.ts','utf8'); console.log(s.includes('运行前检查通过，后续可以接真实生成接口。') ? 'notice-ok' : 'notice-missing');"` 确认 notice 文案未损坏。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- Playwright DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功，console error 为 0。

项目保存：
- 已创建 `.codex-runlogs/project-saves/20260606-214004`，保留最近两个保存点。

下一步：

- 等 Min 确认或继续授权后进入 Phase 10X。
- Phase 10X 建议候选：重新审计剩余 `WorkflowCanvas.tsx` 约 2100 行。pane click 和 image focus 都牵到 selection / redraw mode / Agent attachment 匹配，建议继续单独评估；如果能找到新的低风险纯 helper，可以小批量打包拆。

### Phase 10X - Extract Canvas Image Focus Actions

状态：complete

完成结果：
- 新增 `src/components/workflow/canvas-interactions/use-canvas-image-focus-actions.ts`。
- 将 `focusImageNodeOnCanvas` 从 `WorkflowCanvas.tsx` 迁入 `useCanvasImageFocusActions`。
- 将 `focusAgentImageAttachmentOnCanvas` 从 `WorkflowCanvas.tsx` 迁入 `useCanvasImageFocusActions`。
- 图片节点聚焦的节点中心计算、`requestAnimationFrame`、zoom 和 duration 保持不变。
- Agent 图片附件点击后的 `nodeId`、`placeholderId`、`artifactId`、`imageUrl` 匹配规则保持不变。
- 找不到图片节点时的 notice 文案保持不变。
- `WorkflowCanvas.tsx` 只保留 `useCanvasImageFocusActions` 接线、`setCanvasCenter` 适配、传给 `useCanvasShortcuts` 的 `focusImageNodeOnCanvas` 和传给 `AssistantPanel` 的 `focusAgentImageAttachmentOnCanvas`。
- `WorkflowCanvas.tsx` 从约 2098 行降到约 2054 行。
- `use-canvas-image-focus-actions.ts` 当前约 81 行。
- 未修改任何 API route。
- 未修改 provider / model mapping / request payload semantics。
- 未修改 Agent 文件。
- 未修改 history / undo / redo、selection、overlay、notice 行为语义。

验证结果：
- `rg -n "getWorkflowNodeCenter|CANVAS_IMAGE_FOCUS|focusImageNodeOnCanvas|focusAgentImageAttachmentOnCanvas|getCodexPlaceholderIdFromNode|useCanvasImageFocusActions|setCanvasCenter" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-interactions\use-canvas-image-focus-actions.ts` 确认聚焦实现位于新 hook，`WorkflowCanvas.tsx` 只保留接线和调用点。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- Playwright DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功，console error 为 0。

项目保存：
- 已创建 `.codex-runlogs/project-saves/20260606-215816`，保留最近两个保存点。

下一步：

- 等 Min 确认或继续授权后进入 Phase 10Y。
- Phase 10Y 建议候选：优先重新评估 pane click；它牵到 active edit selection、redraw mode 清理、modal/menu 清理和 Agent image references 清理，建议继续单独 Phase。若先找到更低风险的纯 helper，也可以小批量打包拆。

### Phase 10Y - Extract Pane Click Actions

状态：complete

完成结果：
- 新增 `src/components/workflow/canvas-interactions/use-pane-click-actions.ts`。
- 将 `handlePaneClick` 从 `WorkflowCanvas.tsx` 迁入 `usePaneClickActions`。
- skip pane click、active image edit selection 保留、双击打开新增菜单、Agent 图片引用清理、redraw mode 清理和 modal/menu/context-menu 清理顺序保持不变。
- `WorkflowCanvas.tsx` 只保留 `usePaneClickActions` 接线和 `CanvasStage` 的 `onPaneClick` 调用点。
- `WorkflowCanvas.tsx` 从约 2054 行降到约 2022 行。
- `use-pane-click-actions.ts` 当前约 102 行。
- 未修改任何 API route。
- 未修改 provider / model mapping / request payload semantics。
- 未修改 Agent 文件。
- 未修改 history / undo / redo、selection、overlay、notice 行为语义。

验证结果：
- `rg -n "ReactMouseEvent|shouldClearAgentImageReferencesOnPaneClick|shouldClearRedrawModeOnPaneClick|shouldOpenAddMenuForPaneClick|shouldPreserveActiveEditSelectionOnPaneClick|getActiveEditPaneSelection|usePaneClickActions|handlePaneClick" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-interactions\use-pane-click-actions.ts` 确认 pane click 实现位于新 hook，`WorkflowCanvas.tsx` 只保留接线和调用点。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- Playwright DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功，console error 为 0。

项目保存：
- 已创建 `.codex-runlogs/project-saves/20260606-221458`，保留最近两个保存点。

下一步：

- 已获 Min 继续授权；下一轮进入 Phase 10Z，继续审计剩余 `WorkflowCanvas.tsx` 约 2020 行。
- Phase 10Z 建议候选：优先找一个非 Agent / 非 provider / 非 API route 的剩余 shell 动作或一组低风险纯 helper；若牵到 history commit、selection、notice、overlay 或 fetch/API，则继续单独 Phase。

### Phase 10Z - Extract Canvas Selection Actions

状态：complete

完成结果：
- 新增 `src/components/workflow/canvas-state/use-canvas-selection-actions.ts`。
- 将 `applyCanvasSelectionState` 从 `WorkflowCanvas.tsx` 迁入 `useCanvasSelectionActions`。
- selection ref、selected node/edge ids、focused node id、selected group 清理和 node/edge selected 标记同步顺序保持不变。
- `WorkflowCanvas.tsx` 只保留 `useCanvasSelectionActions` 接线和传给 `useSelectionDrag` / `useCanvasImageFocusActions` / `usePaneClickActions` 的调用点。
- `WorkflowCanvas.tsx` 从约 2022 行降到约 1993 行。
- `use-canvas-selection-actions.ts` 当前约 82 行。
- 未修改任何 API route。
- 未修改 provider / model mapping / request payload semantics。
- 未修改 Agent 文件。
- 未修改 history / undo / redo、selection、overlay、notice 行为语义。

验证结果：
- `rg -n "createCanvasSelectionSnapshot|useCanvasSelectionActions|applyCanvasSelectionState" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-state\use-canvas-selection-actions.ts src\components\workflow\canvas-interactions\use-selection-drag.ts src\components\workflow\canvas-interactions\use-pane-click-actions.ts src\components\workflow\canvas-interactions\use-canvas-image-focus-actions.ts` 确认 selection action 实现位于新 hook，`WorkflowCanvas.tsx` 只保留接线和调用点。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- Playwright DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功，console error 为 0。

项目保存：
- 已创建 `.codex-runlogs/project-saves/20260606-222943`，保留最近两个保存点。

下一步：

- 已获 Min 继续授权；下一轮进入 Phase 11A，继续审计剩余 `WorkflowCanvas.tsx` 约 1990 行。
- Phase 11A 建议候选：继续找非 Agent / 非 provider / 非 API route 的剩余 shell 动作；优先评估 `addNodeAtScreenPoint`、节点参数更新 / prompt box 高度或菜单清理类小 helper 是否能按风险拆分。

### Phase 11A - Extract Add Node Actions

状态：complete

完成结果：
- 新增 `src/components/workflow/canvas-operations/use-add-node-actions.ts`。
- 将 `addNodeAtScreenPoint` 从 `WorkflowCanvas.tsx` 迁入 `useAddNodeActions`。
- 默认屏幕落点、`screenToFlowPosition`、详情页长图拼接节点创建、普通节点创建、可选引用来源查找、引用 upsert、引用连线创建和 `ensureReferenceForEdge` 同步保持不变。
- `"新增节点"` history label、新节点 selection snapshot、关闭 add menu / reference menu 的顺序保持不变。
- `WorkflowCanvas.tsx` 只保留 `useAddNodeActions` 接线和 `EmptyState` / `AddNodeMenu` 的调用点。
- `WorkflowCanvas.tsx` 从约 1993 行降到约 1945 行（以 Node 换行统计为准）。
- `use-add-node-actions.ts` 当前约 106 行。
- 未修改任何 API route。
- 未修改 provider / model mapping / request payload semantics。
- 未修改 Agent 文件。
- 未修改 history / undo / redo、selection、overlay、notice 行为语义。

验证结果：
- `rg -n "addEdge|AddNodeMenuAction|createWorkflowNode\(|createLongImageStitchCanvasNode|createWorkflowNodeReference|upsertWorkflowNodeReference|ensureReferenceForEdge|useAddNodeActions|addNodeAtScreenPoint" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-operations\use-add-node-actions.ts` 确认新增节点实现位于新 hook，`WorkflowCanvas.tsx` 只保留接线和调用点。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- Playwright DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功，console error 为 0。

项目保存：
- 已创建 `.codex-runlogs/project-saves/20260606-224222`，保留最近两个保存点。

下一步：

- 已获 Min 继续授权；下一轮进入 Phase 11B，继续审计剩余 `WorkflowCanvas.tsx` 约 1945 行。
- Phase 11B 建议候选：优先评估节点参数更新 / prompt box 高度更新、资产 drop wrapper 或菜单清理类小块；凡是牵到 history commit、selection、notice、overlay 或 fetch/API 的，继续单独 Phase。

### Phase 11B - Extract Node Param Actions

状态：complete

完成结果：
- 新增 `src/components/workflow/canvas-operations/use-node-param-actions.ts`。
- 将 `updateSelectedNodeParams` 从 `WorkflowCanvas.tsx` 迁入 `useNodeParamActions`。
- 将 `updateSelectedImagePromptBoxHeight` 从 `WorkflowCanvas.tsx` 迁入 `useNodeParamActions`。
- 选中节点参数 merge、节点状态重置为 `ready`、`shouldTrackNodeParamsHistory` 判断和 `"修改节点配置"` history label 保持不变。
- 图片 prompt box 高度 clamp、1px 内变化忽略、只更新 image 节点和不进入 history 的行为保持不变。
- `WorkflowCanvas.tsx` 只保留 `useNodeParamActions` 接线和 `PromptPanelAnchor` 的调用点。
- `WorkflowCanvas.tsx` 从约 1945 行降到约 1882 行（以 Node 换行统计为准）。
- `use-node-param-actions.ts` 当前约 102 行。
- 未修改任何 API route。
- 未修改 provider / model mapping / request payload semantics。
- 未修改 Agent 文件。
- 未修改 history / undo / redo、selection、overlay、notice 行为语义。

验证结果：
- `rg -n "useNodeParamActions|updateSelectedNodeParams|updateSelectedImagePromptBoxHeight|IMAGE_PROMPT_BOX_MIN_HEIGHT|clampImagePromptBoxHeight|shouldTrackNodeParamsHistory|WorkflowNodeParams" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-operations\use-node-param-actions.ts` 确认节点参数实现位于新 hook，`WorkflowCanvas.tsx` 只保留接线和调用点。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- Playwright DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功，console error 为 0。

项目保存：
- 已创建 `.codex-runlogs/project-saves/20260606-225432`，保留最近两个保存点。

下一步：

- 已获 Min 继续授权；下一轮进入 Phase 11C，继续审计剩余 `WorkflowCanvas.tsx` 约 1882 行。
- Phase 11C 建议候选：优先评估资产 drop wrapper、菜单清理类小块或其他不碰 Agent / provider / API route 的剩余 shell 动作；如果牵到 history commit、selection、notice、overlay 或 fetch/API，继续单独 Phase。

### Phase 11C - Extract Canvas Drop Actions

状态：complete

完成结果：
- 新增 `src/components/workflow/canvas-interactions/use-canvas-drop-actions.ts`。
- 将 `onCanvasDragOver` 从 `WorkflowCanvas.tsx` 迁入 `useCanvasDropActions`。
- 将 `onCanvasDrop` 从 `WorkflowCanvas.tsx` 迁入 `useCanvasDropActions`。
- 资产 drag over 的 `preventDefault` / `dropEffect = "copy"` 行为保持不变。
- 资产 drop payload 到媒体插入 payload 的映射、`assetService.recordUse`、资产缓存清理、资产刷新和 notice 文案保持不变。
- 非资产 drop 继续 fallback 到既有 `onCanvasImageDrop`。
- `WorkflowCanvas.tsx` 只保留 `useCanvasDropActions` 接线和 JSX drag/drop 事件调用点。
- `WorkflowCanvas.tsx` 从约 1882 行降到约 1845 行（以 Node 换行统计为准）。
- `use-canvas-drop-actions.ts` 当前约 89 行。
- 未修改任何 API route。
- 未修改 provider / model mapping / request payload semantics。
- 未修改 Agent 文件。
- 未修改 history / undo / redo、selection、overlay、notice 行为语义。

验证结果：
- `rg -n "useCanvasDropActions|onCanvasDragOver|onCanvasDrop|hasAssetDragTransfer|readAssetDragPayload|assetService|DragEvent|ASSET_DRAG_MIME" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-interactions\use-canvas-drop-actions.ts` 确认 drop wrapper 实现位于新 hook，`WorkflowCanvas.tsx` 只保留接线和调用点。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- Playwright DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功，console error 为 0。

项目保存：
- 已创建 `.codex-runlogs/project-saves/20260606-230437`，保留最近两个保存点。

下一步：

- 已获 Min 继续授权；下一轮进入 Phase 11D，继续审计剩余 `WorkflowCanvas.tsx` 约 1845 行。
- Phase 11D 建议候选：优先评估菜单清理类小块、当前 document 创建入口或其他不碰 Agent / provider / API route 的剩余 shell 动作；如果牵到 history commit、selection、notice、overlay 或 fetch/API，继续单独 Phase。

### Phase 11D - Extract Workflow Document Builder

状态：complete

完成结果：
- 新增 `src/components/workflow/canvas-persistence/use-workflow-document-builder.ts`。
- 将 workflow document 创建入口从 `WorkflowCanvas.tsx` 迁入 `useWorkflowDocumentBuilder`。
- `WorkflowCanvas.tsx` 不再直接导入或调用 `buildWorkflowDocument`，只保留 hook 接线和 `reactFlow.toObject().viewport` 读取入口。
- document 的 id、name fallback、nodes、edges、canvasGroups、canvasAssetRefs、viewport 和 history 输入保持不变。
- `WorkflowCanvas.tsx` 行数保持约 1845 行；本 Phase 重点是边界归位，不是行数下降。
- `use-workflow-document-builder.ts` 当前约 49 行。
- 未修改 project document schema。
- 未修改任何 API route。
- 未修改 provider / model mapping / request payload semantics。
- 未修改 Agent 文件。
- 未修改 history / undo / redo、selection、overlay、notice 行为语义。

验证结果：
- `rg -n "useWorkflowDocumentBuilder|createDocument|buildWorkflowDocument|getWorkflowDocumentViewport|WorkflowDocument" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-persistence\use-workflow-document-builder.ts` 确认 document 创建实现位于新 hook，`WorkflowCanvas.tsx` 只保留接线和 viewport 读取点。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- Playwright DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，`.react-flow` 和 `.react-flow__pane` 渲染成功，console error 为 0。

项目保存：
- 已创建 `.codex-runlogs/project-saves/20260606-231454`，保留最近两个保存点。

下一步：

- 已获 Min 继续授权；下一轮进入 Phase 11E，继续审计剩余 `WorkflowCanvas.tsx` 约 1845 行。
- Phase 11E 建议候选：优先评估菜单清理类小块、节点图片编辑事件监听或其他不碰 Agent / provider / API route 的剩余 shell 动作；如果牵到 history commit、selection、notice、overlay 或 fetch/API，继续单独 Phase。

### Phase 11E - Extract Workflow Node Event Listeners

状态：complete

完成结果：
- 新增 `src/components/workflow/canvas-operations/use-workflow-node-event-listeners.ts`。
- 将图片生成取消事件监听从 `WorkflowCanvas.tsx` 迁入 `useWorkflowNodeEventListeners`。
- 将节点 resize history 事件监听从 `WorkflowCanvas.tsx` 迁入 `useWorkflowNodeEventListeners`。
- 将 image generation controller unmount cleanup 从 `WorkflowCanvas.tsx` 迁入 `useWorkflowNodeEventListeners`。
- 将 Redraw / Expand / Crop 的 exit 和 submit window event listeners 从 `WorkflowCanvas.tsx` 迁入 `useWorkflowNodeEventListeners`。
- Redraw / Expand / Crop 缺参数时的 onComplete 错误文案、成功后关闭 active id、失败回传文案保持不变。
- 图片生成取消时的 abort controller 处理、中断状态清理和 notice 文案保持不变。
- 节点 resize history 仍使用 `"调整节点大小"` label，并保持 setTimeout 后取 after snapshot / 回填 before params 的顺序。
- `WorkflowCanvas.tsx` 不再直接导入节点图片编辑事件常量或 submit detail 类型，只保留 `useWorkflowNodeEventListeners` 接线。
- 同步更新 `scripts/verify-workflow-canvas-closeout-audit.mjs`、`scripts/verify-workflow-canvas-executor-boundaries.mjs` 和 `scripts/verify-image-redraw.mjs`，让 guardrail 检查新 hook，而不是要求旧监听继续留在 `WorkflowCanvas.tsx`。
- `WorkflowCanvas.tsx` 从约 1845 行降到约 1646 行（以 Node 换行统计为准）。
- `use-workflow-node-event-listeners.ts` 当前约 283 行。
- 未修改任何 API route。
- 未修改 provider / model mapping / request payload semantics。
- 未修改 Agent 文件。
- 未修改 crop / expand / redraw / generation executor 语义。
- 未修改 history / undo / redo、selection、overlay、notice 行为语义。

验证结果：
- `rg -n "IMAGE_GENERATION_CANCEL_EVENT|NODE_RESIZE_HISTORY_EVENT|NODE_IMAGE_REDRAW|NODE_IMAGE_EXPAND|NODE_IMAGE_CROP|workflow-node-event-contracts|ImageGenerationCancelEventDetail|NodeResizeHistoryEventDetail|RedrawSubmitEventDetail|ExpandSubmitEventDetail|CropSubmitEventDetail|ImageRedrawProcessMode" src\components\workflow\WorkflowCanvas.tsx` 无匹配，确认事件常量 / detail 类型已离开 `WorkflowCanvas.tsx`。
- `rg -n "useWorkflowNodeEventListeners|handleCancelImageGeneration|handleNodeResizeHistory|handleNodeImageRedrawSubmit|handleNodeImageExpandSubmit|handleNodeImageCropSubmit" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-operations\use-workflow-node-event-listeners.ts` 确认监听实现位于新 hook，`WorkflowCanvas.tsx` 只保留 hook 接线。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- `node scripts\verify-image-redraw.mjs` 通过。
- Playwright DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，HTTP 200，`.react-flow` 和 `.react-flow__pane` 渲染成功，console error 为 0。

项目保存：
- 已创建 `.codex-runlogs/project-saves/20260606-232717`，保留最近两个保存点。

下一步：

- 已获 Min 继续授权；下一轮进入 Phase 11F，继续审计剩余 `WorkflowCanvas.tsx` 约 1646 行。
- Phase 11F 建议候选：优先找仍留在 `WorkflowCanvas.tsx` 的低风险 shell action 或菜单清理类逻辑；如果候选牵到 fetch / API、Agent/provider、history commit、selection、overlay 或 notice，继续单独 Phase 并跑完整验证。

### Phase 11F - Extract Canvas View Preferences

状态：complete

完成结果：
- 新增 `src/components/workflow/canvas-shell/use-canvas-view-preferences.ts`。
- 将 Ctrl/⌘ + wheel 的画布缩放监听从 `WorkflowCanvas.tsx` 迁入 `useCanvasViewPreferences`。
- 将 edge flow / minimap / theme 的 localStorage 恢复和保存逻辑迁入 `useCanvasViewPreferences`。
- 将 macOS 撤销 / 重做快捷键 label 恢复逻辑迁入 `useCanvasViewPreferences`。
- 将 minimap node color、grid dot color 和 styled edges 计算接线迁入 `useCanvasViewPreferences`。
- `WorkflowCanvas.tsx` 不再直接导入 `buildWorkflowStyledEdges`、`clampCanvasZoom`、`getCanvasGridDotColor`、`getCanvasMinimapNodeColor` 或 `WorkflowTheme`，只保留 `DEFAULT_CANVAS_VIEWPORT` 和 hook 接线。
- Ctrl/⌘ + wheel 的 target containment、preventDefault / stopPropagation、zoomFactor、clamp、pointer-centered viewport 计算保持不变。
- edge flow / minimap / theme 的 localStorage key、默认值和恢复后再写入的 guard 行为保持不变。
- `CanvasStage` / `CanvasControls` 接收到的 `edgeFlowEnabled`、`minimapVisible`、`theme`、`styledEdges`、`minimapNodeColor`、`gridDotColor` 和快捷键 label 行为保持不变。
- `WorkflowCanvas.tsx` 从约 1646 行降到约 1556 行（以 Node 换行统计为准）。
- `use-canvas-view-preferences.ts` 当前约 148 行。
- 未修改任何 API route。
- 未修改 provider / model mapping / request payload semantics。
- 未修改 Agent 文件。
- 未修改 history / undo / redo、selection、overlay、notice 行为语义。

验证结果：
- `rg -n 'canvasSettingsRestored|themeRestored|setHistoryShortcutLabels|clampCanvasZoom|getCanvasGridDotColor|getCanvasMinimapNodeColor|buildWorkflowStyledEdges|localStorage\.setItem\("minflow\.|localStorage\.getItem\("minflow\.|handleCanvasZoomWheel|useCanvasViewPreferences' src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-shell\use-canvas-view-preferences.ts` 确认视图偏好实现位于新 hook，`WorkflowCanvas.tsx` 只保留 hook 接线。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- Playwright DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，HTTP 200，`.react-flow` 和 `.react-flow__pane` 渲染成功，`data-theme="dark"`，console error 为 0。

项目保存：
- 已创建 `.codex-runlogs/project-saves/20260606-234410`，保留最近两个保存点。

下一步：

- 已获 Min 继续授权；下一轮进入 Phase 11G，继续审计剩余 `WorkflowCanvas.tsx` 约 1556 行。
- Phase 11G 建议候选：优先评估剩余菜单清理函数、modal 打开/关闭小动作或资源清理 cleanup；如果牵到 Agent/provider/API、history commit、selection、overlay 或 notice，继续单独 Phase 并跑完整验证。

### Phase 11G - Extract Canvas Shell Maintenance Hooks

状态：complete

完成结果：
- 新增 `src/components/workflow/canvas-panels/use-canvas-modal-refresh.ts`。
- 新增 `src/components/workflow/canvas-interactions/use-edge-reference-consistency-warning.ts`。
- 新增 `src/components/workflow/canvas-core/use-canvas-object-url-registry.ts`。
- 将 assets / history modal 打开时的刷新 effect 从 `WorkflowCanvas.tsx` 迁入 `useCanvasModalRefresh`。
- 将 development-only edge reference consistency warning 从 `WorkflowCanvas.tsx` 迁入 `useEdgeReferenceConsistencyWarning`。
- 将 blob object URL 记录和 unmount revoke cleanup 从 `WorkflowCanvas.tsx` 迁入 `useCanvasObjectUrlRegistry`。
- `WorkflowCanvas.tsx` 不再直接持有 `assetObjectUrlsRef`、`edgeReferenceValidationSignatureRef` 或 `validateEdgeReferenceConsistency` 导入。
- assets / history modal 打开时仍分别调用 `refreshAssets()` / `refreshHistory()`。
- development-only validation signature、warning 文案和去重行为保持不变。
- blob URL 记录条件、返回原 URL 和 unmount 时 `URL.revokeObjectURL` cleanup 保持不变。
- `WorkflowCanvas.tsx` 从约 1556 行降到约 1520 行（以 Node 换行统计为准）。
- `use-canvas-modal-refresh.ts` 当前约 20 行。
- `use-edge-reference-consistency-warning.ts` 当前约 35 行。
- `use-canvas-object-url-registry.ts` 当前约 23 行。
- 未修改任何 API route。
- 未修改 provider / model mapping / request payload semantics。
- 未修改 Agent 文件。
- 未修改 history / undo / redo、selection、overlay、notice 行为语义。

验证结果：
- `rg -n 'assetObjectUrlsRef|edgeReferenceValidationSignatureRef|validateEdgeReferenceConsistency|workflow-canvas:edge-reference-consistency|activeModal !== "assets"|activeModal !== "history"|URL\.revokeObjectURL|useCanvasModalRefresh|useEdgeReferenceConsistencyWarning|useCanvasObjectUrlRegistry' src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-panels\use-canvas-modal-refresh.ts src\components\workflow\canvas-interactions\use-edge-reference-consistency-warning.ts src\components\workflow\canvas-core\use-canvas-object-url-registry.ts` 确认 maintenance 实现位于新 hooks，`WorkflowCanvas.tsx` 只保留 hook 接线。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- Playwright DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，HTTP 200，`.react-flow` 和 `.react-flow__pane` 渲染成功，`data-theme="dark"`，console error 为 0。

项目保存：
- 已创建 `.codex-runlogs/project-saves/20260606-235712`，保留最近两个保存点。

下一步：

- 已获 Min 继续授权；下一轮进入 Phase 11H，继续审计剩余 `WorkflowCanvas.tsx` 约 1520 行。
- Phase 11H 建议候选：优先评估菜单打开/关闭小动作、Agent 图片引用 UI 状态动作或 notice timer hook；如果牵到 Agent/provider/API、history commit、selection、overlay 或 notice 语义，继续单独 Phase 并跑完整验证。

### Phase 11H - Extract Canvas Notice Hook

状态：complete

完成结果：
- 新增 `src/components/workflow/canvas-shell/use-canvas-notice.ts`。
- 将 `notice` state、`showNotice` 和 notice timer cleanup 从 `WorkflowCanvas.tsx` 迁入 `useCanvasNotice`。
- `WorkflowCanvas.tsx` 只保留 `const { notice, showNotice } = useCanvasNotice();` 接线。
- `showNotice` 的行为保持不变：清理上一个 timer、设置提示文案、2600ms 后隐藏、unmount 时清理未完成 timer。
- JSX 中的 notice 渲染位置和样式保持不变。
- `WorkflowCanvas.tsx` 不再直接持有 `noticeTimerRef` 或 `setNotice`。
- `WorkflowCanvas.tsx` 从约 1520 行降到约 1499 行（以 Node 换行统计为准）。
- `use-canvas-notice.ts` 当前约 33 行。
- 未修改任何 API route。
- 未修改 provider / model mapping / request payload semantics。
- 未修改 Agent 文件。
- 未修改 history / undo / redo、selection、overlay、notice 行为语义。

验证结果：
- `rg -n "noticeTimerRef|setNotice|useCanvasNotice|showNotice" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-shell\use-canvas-notice.ts` 确认 notice timer 实现位于新 hook，`WorkflowCanvas.tsx` 只保留 hook 接线和调用点。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- Playwright DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，HTTP 200，`.react-flow` 和 `.react-flow__pane` 渲染成功，console error 为 0，`data-theme="dark"` 仍存在。

项目保存：
- 已创建 `.codex-runlogs/project-saves/20260607-001009`，保留最近两个保存点。

下一步：

- 已获 Min 继续授权；下一轮进入 Phase 11I，继续审计剩余 `WorkflowCanvas.tsx` 约 1499 行。
- Phase 11I 建议候选：优先评估剩余菜单打开/关闭小动作或 Agent 图片引用 UI 状态动作；如果候选牵到 Agent/provider/API、history commit、selection、overlay 或 notice 语义，继续单独 Phase 并跑完整验证。

### Phase 11I - Extract Canvas Menu Actions

状态：complete

完成结果：
- 新增 `src/components/workflow/canvas-interactions/use-canvas-menu-actions.ts`。
- 将图片右键菜单 outside pointer / Escape dismiss effect 从 `WorkflowCanvas.tsx` 迁入 `useCanvasMenuActions`。
- 将 `clearImageEditContextMenu`、`clearGroupDragMenus`、`clearReferenceMenu`、`clearConnectStartMenus`、`openReferenceMenu`、`clearNodeDragMenus`、`clearImageFocusShortcutUi` 和 `clearDeletedSelectionUi` 从 `WorkflowCanvas.tsx` 迁入 `useCanvasMenuActions`。
- `WorkflowCanvas.tsx` 只保留 `useCanvasMenuActions` 接线和既有调用点。
- 图片右键菜单 `.mf-image-context-menu` 内点击不关闭、外部 pointerdown 关闭、Escape 关闭的行为保持不变。
- 新增节点菜单、引用菜单、图片右键菜单、分组拖拽菜单和删除选区后的 UI 清理行为保持不变。
- `WorkflowCanvas.tsx` 从约 1499 行降到约 1458 行（以 Node 换行统计为准）。
- `use-canvas-menu-actions.ts` 当前约 98 行。
- 未修改任何 API route。
- 未修改 provider / model mapping / request payload semantics。
- 未修改 Agent 文件。
- 未修改 history / undo / redo、selection、overlay、notice 行为语义。

验证结果：
- `rg -n "closeOnOutsidePointer|closeOnEscape|clearImageEditContextMenu|clearGroupDragMenus|clearReferenceMenu|clearConnectStartMenus|openReferenceMenu|clearNodeDragMenus|clearImageFocusShortcutUi|clearDeletedSelectionUi|useCanvasMenuActions" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-interactions\use-canvas-menu-actions.ts` 确认菜单动作实现位于新 hook，`WorkflowCanvas.tsx` 只保留 hook 接线和调用点。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- Playwright DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，HTTP 200，`.react-flow` 和 `.react-flow__pane` 渲染成功，console error 为 0，`data-theme="dark"` 仍存在。

项目保存：
- 已创建 `.codex-runlogs/project-saves/20260607-002223`，保留最近两个保存点。

下一步：

- 已获 Min 继续授权；下一轮进入 Phase 11J，继续审计剩余 `WorkflowCanvas.tsx` 约 1458 行。
- Phase 11J 建议候选：优先评估 `onNodeClick` / Agent 图片引用 UI 状态是否能作为独立 UI hook 迁移；如果判断它会触碰 Agent 产品语义，则跳过，改拆 `handleSelectCanvasGroup` 或其他低风险 shell 接线。

### Phase 11J - Extract Canvas Shell UI Actions

状态：complete

完成结果：
- 新增 `src/components/workflow/canvas-shell/use-canvas-shell-ui-actions.ts`。
- 将新增节点菜单打开入口从 `WorkflowCanvas.tsx` 迁入 `useCanvasShellUiActions`。
- 将 workflow modal 切换 / 关闭入口从 `WorkflowCanvas.tsx` 迁入 `useCanvasShellUiActions`。
- 将选择 canvas group 时的 selected group 设置和菜单清理入口迁入 `useCanvasShellUiActions`。
- 将 `useCanvasImageInsertActions` 的图片右键菜单清理和插入菜单清理接线改用 Phase 11I 已抽出的 `clearImageEditContextMenu` / `clearConnectStartMenus`。
- `WorkflowCanvas.tsx` 只保留 `useCanvasShellUiActions` 接线和既有组件 props 传递。
- 新增节点菜单位置 `{ x: 78, y: Math.max(140, window.innerHeight / 2 - 250) }` 保持不变。
- LeftDock modal 点击时关闭新增菜单 / 引用菜单并 toggle 当前 modal 的行为保持不变。
- Workflow modal close、资产/历史动作关闭 modal、分组选择时关闭菜单的行为保持不变。
- `WorkflowCanvas.tsx` 从约 1458 行降到约 1447 行（以 Node 换行统计为准）。
- `use-canvas-shell-ui-actions.ts` 当前约 61 行。
- 未修改任何 API route。
- 未修改 provider / model mapping / request payload semantics。
- 未修改 Agent 文件。
- 未修改 history / undo / redo、selection、overlay、notice 行为语义。

验证结果：
- `rg -n "closeAssetHistoryModal|handleSelectCanvasGroup|openAddNodeMenu|toggleWorkflowModal|selectCanvasGroup|useCanvasShellUiActions|setActiveModal\(null\)|setActiveModal\(\(current\)|setAddMenuPosition\(\{ x: 78" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-shell\use-canvas-shell-ui-actions.ts` 确认 shell UI 动作实现位于新 hook，`WorkflowCanvas.tsx` 只保留 hook 接线和调用点。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- Playwright DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，HTTP 200，`.react-flow` 和 `.react-flow__pane` 渲染成功，console error 为 0，`data-theme="dark"` 仍存在。

项目保存：
- 已创建 `.codex-runlogs/project-saves/20260607-003456`，保留最近两个保存点。

下一步：

- 已获 Min 继续授权；下一轮进入 Phase 11K，继续审计剩余 `WorkflowCanvas.tsx` 约 1447 行。
- Phase 11K 建议候选：继续避开 Agent 图片引用语义，优先评估 viewport wrapper、lightbox close、或其他不碰 history / selection / overlay 的 shell 接线；如果候选太小，可以和同类 UI shell wrapper 打包。

### Phase 11K - Extract Canvas Viewport Actions

状态：complete

完成结果：
- 新增 `src/components/workflow/canvas-shell/use-canvas-viewport-actions.ts`。
- 将 `getWorkflowDocumentViewport`、`setCanvasViewport`、`restoreCanvasViewport`、`setCanvasCenter`、`screenToFlowPosition`、`getCanvasZoom` 和节点图片 lightbox close 接线从 `WorkflowCanvas.tsx` 迁入 `useCanvasViewportActions`。
- `WorkflowCanvas.tsx` 不再直接持有这些 React Flow viewport / zoom / center wrapper，只保留 hook 接线和传参。
- `useCanvasImageInsertActions`、`useAddNodeActions`、`useCanvasImageInputActions`、Codex 图片落画布相关 hook、详情页 workflow action 和 Agent viewport restore 继续收到等价的函数入口。
- 未修改 Agent/provider/API route/model mapping/request payload semantics。
- 未修改 history / undo / redo、selection、overlay、notice 行为语义。
- `WorkflowCanvas.tsx` 从约 1447 行降到约 1443 行（以 Node 换行统计为准）。
- `use-canvas-viewport-actions.ts` 当前约 55 行。

验证结果：
- `rg -n "reactFlow\\.screenToFlowPosition|reactFlow\\.getZoom\\(\\)|reactFlow\\.setCenter|reactFlow\\.setViewport|setNodeImagePreview\\(null\\)|WorkflowDocument" src\components\workflow\WorkflowCanvas.tsx` 仅剩 `useWorkflowDocumentBuilder` 名称和新 hook 接线相关匹配，确认 viewport wrapper 已离开 `WorkflowCanvas.tsx`。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- Playwright DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，HTTP 200，`.react-flow` 和 `.react-flow__pane` 渲染成功，`data-theme="dark"` 存在，console error 为 0。

项目保存：
- 已创建 `.codex-runlogs/project-saves/20260607-004649`，保留最近两个保存点。

下一步：

- 已获 Min 继续授权；下一轮进入 Phase 11L，继续审计剩余 `WorkflowCanvas.tsx` 约 1443 行。
- Phase 11L 建议候选：优先找仍留在 `WorkflowCanvas.tsx` 的低风险 shell 接线或纯 UI state action；如果候选牵涉 Agent 图片引用语义、provider/API、history commit、selection 或 overlay，则跳过或单独作为高风险 Phase 处理。

### Phase 11L - Move Detail Page Image URL Helper

状态：complete

完成结果：
- 将详情页生成使用的 `getImageUrlFromCanvasNode` 从 `WorkflowCanvas.tsx` 迁入 `src/components/workflow/canvas-operations/detail-page-generation-helpers.ts`，并命名为 `getDetailPageImageUrlFromCanvasNode`。
- `useDetailPageGenerationRunner` 不再要求 `WorkflowCanvas.tsx` 传入图片 URL resolver，而是直接从详情页 operation helper 层读取。
- `WorkflowCanvas.tsx` 不再承担详情页生成 runner 的图片 URL 读取细节，只保留 `useDetailPageGenerationRunner` 接线。
- 未修改 `/api/generate-screen`、`/api/workflow/long-image-stitch` 或任何 API route。
- 未修改 provider/model mapping/request payload semantics。
- 未修改 history / undo / redo、selection、overlay、notice 行为语义。
- `WorkflowCanvas.tsx` 从约 1443 行降到约 1437 行（以 Node 换行统计为准）。

验证结果：
- `rg -n "getImageUrlFromCanvasNode|getDetailPageImageUrlFromCanvasNode|resolveAgentUsableImage" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-operations\detail-page-generation-helpers.ts src\components\workflow\canvas-operations\use-detail-page-generation-runner.ts` 确认旧 helper 已离开 `WorkflowCanvas.tsx`，详情页 runner 使用新 helper。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 首次在 240s 工具 timeout 前已输出到 sanitize 阶段但没有退出码；随后使用更长 timeout 重跑，退出码 0，通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- Playwright DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，HTTP 200，`.react-flow` 和 `.react-flow__pane` 渲染成功，`data-theme="dark"` 存在，console error 为 0。

项目保存：
- 已创建 `.codex-runlogs/project-saves/20260607-005939`，保留最近两个保存点。

下一步：

- 已获 Min 继续授权；下一轮进入 Phase 11M，继续审计剩余 `WorkflowCanvas.tsx` 约 1437 行。
- Phase 11M 建议候选：优先做纯 UI 派生状态 helper，例如 selected node / image context menu node view-state；继续避开 Agent 图片引用语义、provider/API、history commit、selection 和 overlay 行为。

### Phase 11M - Extract Canvas Node View State

状态：complete

完成结果：
- 新增 `src/components/workflow/canvas-shell/use-canvas-node-view-state.ts`。
- 将 `selectedNode` 和 `imageContextMenuNode` 的纯派生逻辑从 `WorkflowCanvas.tsx` 迁入 `useCanvasNodeViewState`。
- `WorkflowCanvas.tsx` 不再直接持有 `rawImageContextMenuNode` 临时变量和右键菜单节点类型筛选细节。
- 图片右键菜单渲染、highlight toggle、send to canvas、add asset 入口保持原样。
- 未修改 Agent/provider/API route/model mapping/request payload semantics。
- 未修改 history / undo / redo、selection、overlay、notice 行为语义。
- `WorkflowCanvas.tsx` 从约 1437 行降到约 1433 行（以 Node 换行统计为准）。
- `use-canvas-node-view-state.ts` 当前约 31 行。

验证结果：
- `rg -n "rawImageContextMenuNode|useCanvasNodeViewState|imageContextMenuNode|selectedNode = useMemo|nodes\.find\(\(node\) => node\.id === selectedNodeId" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-shell\use-canvas-node-view-state.ts` 确认派生逻辑位于新 hook，`WorkflowCanvas.tsx` 只保留接线和使用点。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- Playwright DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，HTTP 200，`.react-flow` 和 `.react-flow__pane` 渲染成功，`data-theme="dark"` 存在，console error 为 0。

项目保存：
- 已创建 `.codex-runlogs/project-saves/20260607-011257`，保留最近两个保存点。

下一步：

- 已获 Min 继续授权；下一轮进入 Phase 11N，继续审计剩余 `WorkflowCanvas.tsx` 约 1433 行。
- Phase 11N 建议候选：继续优先找纯 UI state action 或 shell 接线；若下一个候选只能落到 Agent 图片引用语义、provider/model mapping、history commit、selection 或 overlay，则先单独评估风险再决定是否进入。

### Phase 11N - Extract Canvas Group View State

状态：complete

本阶段白名单：
- `src/components/workflow/WorkflowCanvas.tsx`
- `src/components/workflow/canvas-interactions/use-canvas-group-view-state.ts`
- `docs/workflow-canvas-refactor-status.md`

完成结果：
- 把 `WorkflowCanvas.tsx` 中直接调用 `getCanvasGroupViewState` 的 `useMemo` 迁入 `useCanvasGroupViewState`。
- 保持 `canvasGroups`、`nodes`、`selectedNodeIds`、`selectedGroupId` 和 `getWorkflowNodeSnapInput` 输入不变。
- 不改 group view 渲染、不改分组拖拽、不改 selection/history/overlay/notice 行为。
- `WorkflowCanvas.tsx` 不再直接导入 `getCanvasGroupViewState`，只保留分组视图状态 hook 接线。
- `WorkflowCanvas.tsx` 从约 1433 行降到约 1432 行（以 Node 换行统计为准）。
- `use-canvas-group-view-state.ts` 当前约 37 行。
- 未修改 Agent/provider/API route/model mapping/request payload semantics。
- 未修改 history / undo / redo、selection、overlay、notice 行为语义。

验证结果：
- `rg -n "getCanvasGroupViewState|useCanvasGroupViewState|selectedNodesBounds|groupViews|selectedGroupBounds" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-interactions -g "*.ts" -g "*.tsx"` 确认 `WorkflowCanvas.tsx` 只保留 hook 接线，计算实现位于 `canvas-interactions`。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- Playwright DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，HTTP 200，`.react-flow` 和 `.react-flow__pane` 渲染成功，`data-theme="dark"` 存在，console error 为 0。

项目保存：
- 已创建 `.codex-runlogs/project-saves/20260607-012311`，保留最近两个保存点。

下一步：
- 已获 Min 睡前继续授权；下一轮进入 Phase 11O 前先审计剩余 `WorkflowCanvas.tsx` 约 1432 行。
- Phase 11O 建议候选：优先评估 Agent 图片引用相关块能否按“UI-only view/adaptor state”边界拆出；如果会改变 Agent 语义、provider/model mapping、history commit、selection 或 overlay 行为，则停止并只汇报风险，不硬拆。

### Phase 11O - Extract Canvas Runtime Refs

状态：complete

本阶段白名单：
- `src/components/workflow/WorkflowCanvas.tsx`
- `src/components/workflow/canvas-shell/use-canvas-runtime-refs.ts`
- `docs/workflow-canvas-refactor-status.md`

完成结果：
- 把 `WorkflowCanvas.tsx` 中的运行期 ref 初始化迁入 `useCanvasRuntimeRefs`。
- 保持 `canvasRootRef`、`workflowIdRef`、节点/连线/分组/资产/selection refs、Codex placeholder snapshot refs 和 image generation controller refs 的初始值不变。
- 不移动任何 `.current` 读写、不改 snapshot/history/selection/overlay/notice 行为。
- `WorkflowCanvas.tsx` 继续保留 ref 同步 effect 和 snapshot/history 调度入口，本阶段只迁移 ref 容器初始化。
- 因自定义 hook 返回的 ref 不会被 `react-hooks/exhaustive-deps` 自动识别为稳定 ref，已补齐相关依赖数组；ref 对象本身保持稳定，行为不变。
- `WorkflowCanvas.tsx` 从约 1432 行降到约 1423 行（以 Node 换行统计为准）。
- `use-canvas-runtime-refs.ts` 当前约 39 行。
- 未修改 Agent/provider/API route/model mapping/request payload semantics。
- 未修改 history / undo / redo、selection、overlay、notice 行为语义。

验证结果：
- `rg -n "useCanvasRuntimeRefs|const .*Ref = useRef|useRef<|canvasRootRef|workflowIdRef|pendingCodexReferenceNodeIdsRef|codexGenerationBeforeSnapshotByPlaceholderRef|imageGenerationControllersRef" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-shell\use-canvas-runtime-refs.ts` 确认运行期 ref 初始化位于新 hook，`WorkflowCanvas.tsx` 只保留 hook 接线和 `createCanvasSnapshotRef`。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- Playwright DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，HTTP 200，`.react-flow` 和 `.react-flow__pane` 渲染成功，`data-theme="dark"` 存在，console error 为 0。

项目保存：
- 已创建 `.codex-runlogs/project-saves/20260607-013246`，保留最近两个保存点。

下一步：
- 已获 Min 睡前继续授权；下一轮进入 Phase 11P 前先检查工作区干净并创建保存点。
- Phase 11P 建议候选：继续沿 runtime refs 方向，把节点/连线/分组/资产/selection 的 ref 同步 effects 收进 `useCanvasRuntimeRefs` 或同目录小 hook；仍然不动 Agent/provider/model mapping/history commit 语义。

### Phase 11P - Extract Canvas Runtime Ref Sync

状态：complete

本阶段白名单：
- `src/components/workflow/WorkflowCanvas.tsx`
- `src/components/workflow/canvas-shell/use-canvas-runtime-refs.ts`
- `docs/workflow-canvas-refactor-status.md`

完成结果：
- 把 `WorkflowCanvas.tsx` 中同步 nodes / edges / groups / asset refs / selection ref 的 5 个 effects 迁入 `useCanvasRuntimeRefSync`。
- 在 `WorkflowCanvas.tsx` 原位置调用 `useCanvasRuntimeRefSync`，保持 effect 注册顺序贴近原实现。
- 不改 snapshot 创建、history commit、selection 行为、overlay 或 notice 语义。
- `WorkflowCanvas.tsx` 不再直接持有 nodes/edges/groups/asset refs 和 selection ref 的同步 effect 细节。
- `use-canvas-runtime-refs.ts` 同时承载 runtime ref 初始化和同步 helper，读写内容保持原样。
- `WorkflowCanvas.tsx` 从约 1423 行降到约 1405 行（以 Node 换行统计为准）。
- `use-canvas-runtime-refs.ts` 当前约 93 行。
- 未修改 Agent/provider/API route/model mapping/request payload semantics。
- 未修改 history / undo / redo、selection、overlay、notice 行为语义。

验证结果：
- `rg -n "useCanvasRuntimeRefSync|nodesRef\.current = nodes|edgesRef\.current = edges|canvasGroupsRef\.current = canvasGroups|canvasAssetRefsRef\.current = canvasAssetRefs|selectionRef\.current = \{" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-shell\use-canvas-runtime-refs.ts` 确认同步实现位于新 hook，`WorkflowCanvas.tsx` 只保留 hook 调用。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- Playwright DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，HTTP 200，`.react-flow` 和 `.react-flow__pane` 渲染成功，`data-theme="dark"` 存在，console error 为 0。

项目保存：
- 已创建 `.codex-runlogs/project-saves/20260607-014219`，保留最近两个保存点。

下一步：
- 已获 Min 睡前继续授权；下一轮进入 Phase 11Q 前先检查工作区干净并创建保存点。
- Phase 11Q 建议候选：进入受控 snapshot accessors 拆分，只迁移 `createCanvasSnapshotRef` / `getCurrentCanvasSnapshot` / `applyCanvasSnapshot` 这类快照读写桥接；暂不碰 Agent/provider/model mapping，也不改 history commit / undo / redo 语义。

### Phase 11Q - Extract Canvas Snapshot Accessors

状态：complete

本阶段白名单：
- `src/components/workflow/WorkflowCanvas.tsx`
- `src/components/workflow/canvas-state/use-canvas-snapshot-accessors.ts`
- `docs/workflow-canvas-refactor-status.md`

完成结果：
- 把 `createCanvasSnapshotRef`、`getCurrentCanvasSnapshot`、`applyCanvasSnapshot` 迁入 `useCanvasSnapshotAccessors`。
- 保持 snapshot 创建、应用顺序、refs 同步、selected group 清理和 selected node/edge ids 恢复逻辑不变。
- 暂不移动 `commitCanvasHistory`、`applyCanvasStateChange`、undo / redo 调度，不碰 Agent/provider/model mapping。
- `WorkflowCanvas.tsx` 不再直接导入 `createCanvasSnapshotFromState` / `prepareCanvasSnapshotForApply`，也不再直接持有 `CanvasSelectionSnapshot` 类型和 snapshot accessor 实现。
- `WorkflowCanvas.tsx` 继续保留 history commit / apply state change / undo / redo 调度入口。
- `WorkflowCanvas.tsx` 从约 1405 行降到约 1348 行（以 Node 换行统计为准）。
- `use-canvas-snapshot-accessors.ts` 当前约 129 行。
- 未修改 Agent/provider/API route/model mapping/request payload semantics。
- 未修改 history commit / undo / redo 语义；snapshot 创建和应用逻辑保持等价迁移。

验证结果：
- `rg -n "useCanvasSnapshotAccessors|createCanvasSnapshotFromState|prepareCanvasSnapshotForApply|CanvasSelectionSnapshot|createCanvasSnapshotRef|applyCanvasSnapshot|getCurrentCanvasSnapshot|useRef" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-state\use-canvas-snapshot-accessors.ts` 确认 snapshot accessor 实现在新 hook，`WorkflowCanvas.tsx` 只保留 hook 接线和调用传递。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- Playwright DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，HTTP 200，`.react-flow` 和 `.react-flow__pane` 渲染成功，`data-theme="dark"` 存在，console error 为 0。

项目保存：
- 已创建 `.codex-runlogs/project-saves/20260607-015030`，保留最近两个保存点。

下一步：
- 已获 Min 睡前继续授权；下一轮进入 Phase 11R 前先检查工作区干净并创建保存点。
- Phase 11R 建议候选：如果继续碰 history，只迁移 `commitCanvasHistory` / `applyCanvasStateChange` / undo / redo 这组调度到受控 hook，并完整跑 history 验证；如果审计发现会改变撤销/重做语义，则停止不拆。

### Phase 11R - Extract Canvas History Actions

状态：complete

本阶段白名单：
- `src/components/workflow/WorkflowCanvas.tsx`
- `src/components/workflow/canvas-state/use-canvas-history-actions.ts`
- `docs/workflow-canvas-refactor-status.md`

完成结果：
- 新增 `src/components/workflow/canvas-state/use-canvas-history-actions.ts`。
- 把 `commitCanvasHistory`、`applyCanvasStateChange`、undo / redo 调度迁入 `useCanvasHistoryActions`。
- 保持 `commitCanvasSnapshotHistory`、`undoCanvasHistory`、`redoCanvasHistory` 的调用顺序和 notice 文案不变。
- `WorkflowCanvas.tsx` 不再直接导入 `commitCanvasSnapshotHistory`、`undoCanvasHistory`、`redoCanvasHistory` 或 `CanvasSnapshot` 类型，只保留 history action hook 接线和调用点。
- 不改 snapshot 结构、不改 undo / redo 栈语义、不碰 Agent/provider/model mapping。
- `WorkflowCanvas.tsx` 从约 1348 行降到约 1319 行（以 Node 换行统计为准）。
- `use-canvas-history-actions.ts` 当前约 69 行。
- 未修改 Agent/provider/API route/model mapping/request payload semantics。
- 未修改 history / undo / redo、selection、overlay、notice 行为语义。

验证结果：
- `rg -n "useCanvasHistoryActions|commitCanvasSnapshotHistory|undoCanvasHistory|redoCanvasHistory|applyCanvasHistoryResult|commitCanvasHistory|applyCanvasStateChange|undoCanvasAction|redoCanvasAction|CanvasSnapshot" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-state\use-canvas-history-actions.ts` 确认 history action 实现在新 hook，`WorkflowCanvas.tsx` 只保留 hook 接线和使用点。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- Playwright DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，HTTP 200，`.react-flow` 和 `.react-flow__pane` 渲染成功，`data-theme="dark"` 存在，console error 为 0。

项目保存：
- 已创建 `.codex-runlogs/project-saves/20260607-015900`，保留最近两个保存点。

下一步：
- 已获 Min 睡前继续授权；下一轮进入 Phase 11S 前先检查工作区干净并创建保存点。
- Phase 11S 建议候选：继续审计 `WorkflowCanvas.tsx` 约 1319 行，优先拆低风险 shell/state 接线；如果要碰 Agent 图片引用语义、provider/model mapping、真实 API 请求、selection/overlay 或 history 语义，则停止并单独评估。

### Phase 11S - Extract Canvas Overlays Layer

状态：complete

本阶段白名单：
- `src/components/workflow/WorkflowCanvas.tsx`
- `src/components/workflow/canvas-shell/CanvasOverlays.tsx`
- `docs/workflow-canvas-refactor-status.md`

完成结果：
- 新增 `src/components/workflow/canvas-shell/CanvasOverlays.tsx`。
- 将非 Agent 的 overlay / shell UI 组合层从 `WorkflowCanvas.tsx` 迁入 `CanvasOverlays`，包括图片右键菜单、资产创建弹窗、隐藏导入 input、TopBar、LeftDock、CanvasControls、EmptyState、AddNodeMenu、PromptPanel、notice、图片 lightbox 和 `WorkflowModals`。
- `WorkflowCanvas.tsx` 不再直接导入 `AddNodeMenu`、`LeftDock`、`AddCanvasAssetsDialog`、`CanvasControls`、`EmptyState`、`ImageNodeContextMenu`、`PromptPanelAnchor`、`WorkflowModals` 或 `WorkflowImageLightbox`，只保留 `CanvasOverlays` 接线。
- Agent Panel 暂未迁移，避免把 Agent 图片引用语义混入本阶段。
- 未修改 UI 样式、组件行为、history / undo / redo、selection、overlay 或 notice 语义。
- 未修改 Agent/provider/API route/model mapping/request payload semantics。
- `WorkflowCanvas.tsx` 从约 1319 行降到约 1287 行（以 Node 换行统计为准）。
- `CanvasOverlays.tsx` 当前约 151 行。

验证结果：
- `rg -n "CanvasOverlays|AddNodeMenu|LeftDock|AddCanvasAssetsDialog|ImageNodeContextMenu|PromptPanelAnchor|WorkflowModals|WorkflowImageLightbox|CanvasControls|EmptyState" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-shell\CanvasOverlays.tsx` 确认 `WorkflowCanvas.tsx` 只保留 `CanvasOverlays` 导入和接线，具体 UI 组合位于新组件。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- Playwright DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，HTTP 200，`.react-flow` 和 `.react-flow__pane` 渲染成功，`data-theme="dark"` 存在，console error 为 0。

项目保存：
- 已创建 `.codex-runlogs/project-saves/20260607-020843`，保留最近两个保存点。

下一步：
- 已获 Min 睡前继续授权；下一轮进入 Phase 11T 前先检查工作区干净并创建保存点。
- Phase 11T 建议候选：继续审计 `WorkflowCanvas.tsx` 约 1287 行，优先评估是否能拆出纯前端 image source stabilizer 或继续收拢 shell prop builder；继续避开 Agent 图片引用语义、provider/model mapping、真实 API 请求和 history/selection/overlay 语义变化。

### Phase 11T - Extract Workflow Image Source Stabilizer

状态：complete

本阶段白名单：
- `src/components/workflow/WorkflowCanvas.tsx`
- `src/components/workflow/canvas-operations/use-workflow-image-source-stabilizer.ts`
- `docs/workflow-canvas-refactor-status.md`

完成结果：
- 新增 `src/components/workflow/canvas-operations/use-workflow-image-source-stabilizer.ts`。
- 将图片操作链路共用的 `stabilizeWorkflowImageNodeSource` 回调迁入 `useWorkflowImageSourceStabilizer`。
- 保持 `ensureWorkflowImageStableSourceUrl`、`applyWorkflowImageStableSourceToNode`、`nodesRef.current` 更新和 `setNodes(nextNodes)` 的调用顺序不变。
- `WorkflowCanvas.tsx` 只保留 `useWorkflowImageSourceStabilizer({ nodesRef, setNodes })` 接线，并继续把同一个稳定化入口传给插入图片、Redraw、Crop 和 Outpaint runner。
- 未修改 Agent 图片引用准备逻辑；`WorkflowCanvas.tsx` 中 Agent 专用的 stable source 诊断路径保持原样。
- 未修改 provider/API route/model mapping/request payload semantics。
- 未修改 history / undo / redo、selection、overlay 或 notice 行为语义。
- `WorkflowCanvas.tsx` 从约 1287 行降到约 1275 行（以 Node 换行统计为准）。
- `use-workflow-image-source-stabilizer.ts` 当前约 34 行。

验证结果：
- `rg -n "useWorkflowImageSourceStabilizer|stabilizeWorkflowImageNodeSource|ensureWorkflowImageStableSourceUrl|applyWorkflowImageStableSourceToNode" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-operations\use-workflow-image-source-stabilizer.ts` 确认通用稳定化回调已迁入新 hook，Agent 专用稳定化路径仍留在原处。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- Playwright DOM 冒烟通过：打开 `/canvas/project/codex-phase7d-smoke`，HTTP 200，`.react-flow` 和 `.react-flow__pane` 渲染成功，`data-theme="dark"` 存在，console error 为 0。

项目保存：
- 已创建 `.codex-runlogs/project-saves/20260607-021949`，保留最近两个保存点。

下一步：
- 已获 Min 睡前继续授权；下一轮进入 Phase 11U 前先检查工作区干净并创建保存点。
- Phase 11U 建议候选：继续审计 `WorkflowCanvas.tsx` 约 1275 行。剩余明显大块主要是 Agent 图片引用适配、model resolver helper 和 shell prop 接线；默认继续避开 Agent/provider/model mapping，除非能找到纯 shell 接线拆分且不会只为了藏 props 而牺牲可读性。

### Phase 11U - Extract Canvas Agent Image References

状态：complete

本阶段白名单：
- `src/components/workflow/WorkflowCanvas.tsx`
- `src/components/workflow/canvas-operations/use-canvas-agent-image-references.ts`
- `docs/workflow-canvas-refactor-status.md`

完成结果：
- 新增 `src/components/workflow/canvas-operations/use-canvas-agent-image-references.ts`。
- 将 Agent 图片引用适配层从 `WorkflowCanvas.tsx` 迁入 `useCanvasAgentImageReferences`，包括：
  - AssistantPanel open state。
  - Agent image reference node ids / pinned state。
  - `validAgentImageReferenceNodeIds`、`agentImageReferences`、Agent context selected/focused ids。
  - `prepareAgentImageReferenceAttachments`。
  - 点击 image node 打开 AssistantPanel 并设置图片引用的 `onNodeClick`。
  - 图片引用 pin / clear / remove / toggle 动作。
- 保持 `resolveAgentUsableImage`、Codex diagnostic trace、stable source 准备、fallback asset 可读性检查和 unreadable/ready status 构建逻辑不变。
- `WorkflowCanvas.tsx` 不再直接导入 Agent 图片引用 helper、Codex diagnostic helper、stable source helper 或 Agent attachment/reference 类型；只保留 hook 接线和传给 `useWorkflowAgent` / `AssistantPanel` / `usePaneClickActions` 的必要入口。
- 未修改 Agent 回答策略、Agent route、provider/API route、model mapping 或 request payload semantics。
- 未修改 history / undo / redo、selection、overlay 或 notice 行为语义。
- `WorkflowCanvas.tsx` 从约 1275 行降到约 1138 行（以 Node 换行统计为准）。
- `use-canvas-agent-image-references.ts` 当前约 216 行。

验证结果：
- `rg -n "useCanvasAgentImageReferences|validAgentImageReferenceNodeIds|agentImageReferences|agentContextSelectedNodeIds|agentContextFocusedNodeId|prepareAgentImageReferenceAttachments|onNodeClick|resolveAgentUsableImage|hasReadableWorkflowImageAsset|createCodexDiagnosticTraceId" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-operations\use-canvas-agent-image-references.ts` 确认实现位于新 hook，`WorkflowCanvas.tsx` 只保留 hook 接线和使用点。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- Playwright DOM + AssistantPanel 冒烟通过：临时启动当前 build 到 `http://127.0.0.1:3021/canvas/project/codex-phase7d-smoke`，HTTP 200，`.react-flow`、`.react-flow__pane`、`data-theme="dark"` 存在，点击 `button[aria-label*="Workflow Agent"]` 后 `.mf-agent-panel` 出现，console error 为 0；验证后 3021 临时服务已关闭。

项目保存：
- 已创建 `.codex-runlogs/project-saves/20260607-080742`，保留最近两个保存点。

下一步：
- 已获 Min 授权继续；下一轮进入 Phase 11V 前先检查工作区干净并创建保存点。
- Phase 11V 建议候选：继续审计 `WorkflowCanvas.tsx` 约 1138 行。剩余大块主要是 model resolver helper 和 shell prop 接线；model resolver 涉及 provider/model mapping，默认不碰。优先找非 provider、非 Agent、非 history/selection/overlay 的真实职责块，否则先做 closeout 风险审计。

### Phase 11V - Move AssistantPanel JSX Into CanvasOverlays

状态：complete

本阶段白名单：
- `src/components/workflow/WorkflowCanvas.tsx`
- `src/components/workflow/canvas-shell/CanvasOverlays.tsx`
- `docs/workflow-canvas-refactor-status.md`

完成结果：
- 将 `AssistantPanel` 的 JSX 渲染从 `WorkflowCanvas.tsx` 迁入 `CanvasOverlays`。
- `CanvasOverlays` 新增 `assistantPanelProps`，类型使用 `ComponentProps<typeof AssistantPanel>`，并在 overlay 组合层末尾渲染 `<AssistantPanel {...assistantPanelProps} />`。
- `WorkflowCanvas.tsx` 不再直接导入 `AssistantPanel`，只把原有 `AssistantPanel` props 原样传给 `CanvasOverlays`。
- 保持 Agent controller、Agent 图片引用、Codex sidecar 图片生成回调和画布聚焦回调不变。
- 未修改 Agent route、provider/API route、model mapping 或 request payload semantics。
- 未修改 history / undo / redo、selection、overlay 或 notice 行为语义。
- `WorkflowCanvas.tsx` 从约 1137 行降到约 1136 行（以 PowerShell `Get-Content` 换行统计为准）。本阶段重点是 shell 职责归位，不追求大幅减行。
- `CanvasOverlays.tsx` 当前约 154 行。

验证结果：
- `rg -n "AssistantPanel|assistantPanelProps|CanvasOverlays" src\components\workflow\WorkflowCanvas.tsx src\components\workflow\canvas-shell\CanvasOverlays.tsx` 确认 `WorkflowCanvas.tsx` 不再直接导入/渲染 `AssistantPanel`，具体渲染位于 `CanvasOverlays`。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `npx.cmd tsc --noEmit` 通过。
- `npm.cmd run lint` 通过。
- `npm.cmd run build` 通过。
- `npm.cmd run verify:canvas-history` 通过。
- `node scripts\verify-canvas-project-persistence.mjs` 通过。
- `node scripts\verify-canvas-image-source-stability.mjs` 通过。
- `node scripts\verify-workflow-canvas-closeout-audit.mjs` 通过。
- `node scripts\verify-workflow-canvas-executor-boundaries.mjs` 通过。
- Playwright DOM + AssistantPanel 冒烟通过：临时启动当前 build 到 `http://127.0.0.1:3021/canvas/project/codex-phase7d-smoke`，HTTP 200，`.react-flow`、`.react-flow__pane`、`data-theme="dark"` 存在，点击 `button[aria-label*="Workflow Agent"]` 后 `.mf-agent-panel` 出现，console error 为 0；验证后 3021 临时服务已关闭。

项目保存：
- 已创建 `.codex-runlogs/project-saves/20260607-083102`，保留最近两个保存点。

下一步：
- 已获 Min 授权继续；下一轮进入 Phase 11W 前先检查工作区干净并创建保存点。
- Phase 11W 建议候选：继续审计 `WorkflowCanvas.tsx` 约 1136 行。剩余明显职责主要是 model resolver helper、runner/Agent/shell props 接线和少量 glue code；model resolver 涉及 provider/model mapping，默认不碰。下一步优先做 closeout 风险审计，确认是否还有值得拆的真实职责块；如果只剩把 props 包起来、或者会碰 provider/API/model/history/selection/overlay 语义，就停止大拆并进入收尾报告。

### Phase 11W - WorkflowCanvas Closeout Risk Audit

状态：complete

本阶段白名单：
- `docs/workflow-canvas-refactor-status.md`

完成结果：
- 本阶段只做 closeout 风险审计，不修改运行时代码。
- 重新审计 `WorkflowCanvas.tsx` 当前约 1136 行的剩余职责：
  - 顶层 model resolver helper：`findApiSettingsDefaultModel`、`getReasoningModelId`、`getReasoningModelConfigId`、`getImageModelId`、`getImageModelConfigId`，位于 `WorkflowCanvas.tsx` 约 108-149 行。
  - `WorkflowCanvasInner` 中主要剩余内容是 React Flow 状态入口、已抽离 hooks 的编排接线、runner 注入、Agent controller 注入、快捷键 / pane click 注入和 root JSX。
  - root JSX 已经收敛为 `WorkflowRedrawProvider`、canvas root、`CanvasStage` 和 `CanvasOverlays`，不再直接承载大量内嵌 UI 子组件。
- 审计判断：
  - model resolver helper 是真实剩余逻辑，但属于 provider/model mapping 边界；按当前工作流默认禁止触碰，不应在普通瘦身 Phase 里顺手迁移。
  - `CanvasStage` / `CanvasOverlays` 的 props 接线仍然较长，但属于 shell composition；继续把 props 包成 builder 或再套一层 hook，只会把复杂度藏起来，不会真正减少耦合。
  - Agent controller 接线仍在 `WorkflowCanvas.tsx`，但当前工作不是 Agent 优化；继续拆会进入 Agent 行为 / action 注入边界，不适合作为默认低风险 Phase。
  - history / selection / overlay / notice 已经受控迁移到对应 hooks 和 overlay 层；剩余使用点是 shell 调度入口，不能为了行数继续移动。
- 结论：`WorkflowCanvas.tsx` 当前已从原始巨型文件进入 shell/orchestrator 形态。继续默认大拆的收益开始低于风险；后续应优先进入最终 closeout 报告，而不是继续按行数拆。
- 未修改 Agent/provider/API route/model mapping/request payload semantics。
- 未修改 history / undo / redo、selection、overlay 或 notice 行为语义。

验证结果：
- `rg -n "^function |^export default function|^  const .* = use|^  use[A-Z]" src\components\workflow\WorkflowCanvas.tsx` 确认剩余结构以 helper、hook orchestration 和 shell entry 为主。
- `rg -n "model|Model|provider|API|api|history|selection|overlay|notice|Agent|agent" src\components\workflow\WorkflowCanvas.tsx` 确认剩余高风险关键词主要集中在 model resolver、Agent 注入、history/selection/notice shell 接线。
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `git status --short` 仅包含本阶段文档变更后提交，提交后工作区干净。

项目保存：
- 已创建 `.codex-runlogs/project-saves/20260607-084542`，保留最近两个保存点。

下一步：
- 已获 Min 授权继续；下一轮建议进入 Phase 11X / Closeout Report。
- Phase 11X 建议候选：生成最终收尾报告，列出 `WorkflowCanvas.tsx` 当前行数、各拆分目录职责、已完成 Phase / commit、完整验证结果、仍需人工检查点，以及“如果未来要继续拆，必须单独确认的高风险候选”：model resolver 迁移、Agent controller 注入迁移、整层 shell 文件重命名/搬迁。

### Phase 11X - WorkflowCanvas Refactor Closeout Report

状态：complete

本阶段白名单：
- `docs/workflow-canvas-refactor-closeout-report.md`
- `docs/workflow-canvas-refactor-status.md`

完成结果：
- 新增最终收尾报告：`docs/workflow-canvas-refactor-closeout-report.md`。
- 报告记录：
  - `WorkflowCanvas.tsx` 当前 1136 行。
  - 当前 `WorkflowCanvas.tsx` 的定位：shell/orchestrator，而不是功能实现桶。
  - `canvas-shell`、`canvas-core`、`canvas-state`、`canvas-persistence`、`canvas-panels`、`canvas-interactions`、`canvas-operations`、`crop`、`expand`、`redraw`、`generation`、`agent` 的职责边界。
  - Phase 0 到 Phase 11W 的 commit ledger。
  - 最近一次运行时代码变更 Phase 11V 的完整验证结果。
  - 后续必须单独确认的高风险候选：model resolver 迁移、Agent controller 注入迁移、整层 shell 文件搬迁。
- 本阶段未修改运行时代码。
- 本阶段结论：当前 WorkflowCanvas 瘦身工作流应视为收尾完成；未来继续拆应作为新的、明确范围的工作流处理。

验证结果：
- `git diff --check` 通过；仅出现 Windows CRLF 提醒，不是失败。
- `git status --short` 仅包含本阶段文档变更后提交，提交后工作区干净。

项目保存：
- 已创建 `.codex-runlogs/project-saves/20260607-085037`，保留最近两个保存点。

下一步：
- 默认不继续拆 `WorkflowCanvas.tsx`。
- 如果 Min 后续要继续推进，建议开新工作流，并在开始前明确选择一个高风险方向：model resolver、Agent controller boundary，或纯文件名层面的 shell relocation。
