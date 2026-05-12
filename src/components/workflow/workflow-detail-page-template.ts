import { createWorkflowNode } from "./workflow-data";
import { syncNodeReferencesWithEdges } from "./workflow-reference-sync";
import type {
  WorkflowCanvasEdge,
  WorkflowCanvasNode,
  WorkflowImageParams,
  WorkflowTextParams,
} from "./workflow-types";

type CreateOneClickDetailPageWorkflowInput = {
  basePosition: { x: number; y: number };
  existingNodeCount: number;
  productNode?: WorkflowCanvasNode | null;
};

export type OneClickDetailPageWorkflowTemplate = {
  name: string;
  nodes: WorkflowCanvasNode[];
  edges: WorkflowCanvasEdge[];
  productNodeId: string;
  createdNodeIds: string[];
};

type DetailScreenDefinition = {
  title: string;
  goal: string;
};

const DETAIL_SCREEN_DEFINITIONS: DetailScreenDefinition[] = [
  {
    title: "01 首屏海报母版",
    goal: "生成详情页第一屏母版，建立整套详情页的视觉风格、色调、光影、版式和产品呈现方式。",
  },
  {
    title: "02 痛点需求页",
    goal: "围绕目标用户痛点、使用需求和购买动机展开，让产品出现得有必要。",
  },
  {
    title: "03 核心卖点 A",
    goal: "拆解第一个核心卖点，用标题、局部放大和信息模块强化价值。",
  },
  {
    title: "04 核心卖点 B",
    goal: "拆解第二个核心卖点，保持产品主体一致，换一个角度讲清楚优势。",
  },
  {
    title: "05 材质结构页",
    goal: "表现产品结构、材质、工艺或成分，用专业信息模块建立品质背书。",
  },
  {
    title: "06 使用场景页",
    goal: "把产品放入真实使用场景或目标人群语境中，强调代入感和生活方式。",
  },
  {
    title: "07 细节质感页",
    goal: "放大产品关键细节、纹理、Logo、接口、材质或工艺，突出精致度。",
  },
  {
    title: "08 对比说明页",
    goal: "通过前后对比、普通款对比或竞品对比，说明用户为什么要选择它。",
  },
  {
    title: "09 使用方法页",
    goal: "用步骤、图标和局部示意说明产品如何使用，降低理解成本。",
  },
  {
    title: "10 适用指南页",
    goal: "说明适用人群、适用场景、选择建议和规格信息，帮助用户做决策。",
  },
  {
    title: "11 包装清单页",
    goal: "展示包装、配件、清单、到手内容或开箱视觉，让购买预期更明确。",
  },
  {
    title: "12 信任背书页",
    goal: "展示资质、口碑、工艺、品牌背书或服务保障，增强购买信任。",
  },
  {
    title: "13 收尾转化页",
    goal: "总结核心卖点和信任背书，形成收尾成交页，强调购买理由。",
  },
];

export const UNIVERSAL_DETAIL_PAGE_SKILL_ID = "universal_detail_page_skill";
export const DETAIL_PAGE_SCREEN_WORKFLOW_ROLE = "detail_page_screen";
export const DETAIL_PAGE_STITCH_WORKFLOW_ROLE = "detail_page_long_image_stitch";
export const DETAIL_PAGE_MAX_SCREEN_COUNT = DETAIL_SCREEN_DEFINITIONS.length;

export type UniversalDetailPageImageReference = {
  nodeId?: string;
  title: string;
  imageUrl?: string;
  imageName?: string;
};

export type UniversalDetailPageWorkflowInput = {
  basePosition: { x: number; y: number };
  existingNodeCount: number;
  productNodes?: WorkflowCanvasNode[];
  productImageReferences?: UniversalDetailPageImageReference[];
  analysisSummary: string;
  sellingPoints: string;
  designStyle: string;
  aspectRatio: string;
  resolution: WorkflowImageParams["resolution"];
  imageCount: number;
};

export type UniversalDetailPageWorkflowTemplate = OneClickDetailPageWorkflowTemplate & {
  screenImageNodeIds: string[];
  stitchNodeId: string;
};

function createTemplateId(prefix: string, timestamp: number, index: number) {
  return `${prefix}-${timestamp}-${index}`;
}

function createWorkflowEdge(source: string, target: string, timestamp: number, index: number): WorkflowCanvasEdge {
  return {
    id: `edge-${source}-${target}-${timestamp}-${index}`,
    source,
    sourceHandle: "right",
    target,
    targetHandle: "left",
    type: "workflow",
    animated: false,
    selected: false,
  };
}

function getPromptFolderLabel(input: Pick<UniversalDetailPageWorkflowInput, "sellingPoints" | "designStyle">) {
  const hasSellingPoints = input.sellingPoints.trim().length > 0;
  const hasDesignStyle = input.designStyle.trim().length > 0;

  if (hasSellingPoints && hasDesignStyle) return "有-2";
  if (hasSellingPoints) return "有卖点";
  if (hasDesignStyle) return "有设计";
  return "空-1";
}

function normalizeScreenCount(value: number | undefined) {
  if (!Number.isFinite(value)) return 4;
  return Math.min(Math.max(Math.floor(value ?? 4), 1), DETAIL_PAGE_MAX_SCREEN_COUNT);
}

function createTextTemplateNode(input: {
  id: string;
  index: number;
  title: string;
  prompt: string;
  position: { x: number; y: number };
  width?: number;
  height?: number;
}): WorkflowCanvasNode {
  const node = createWorkflowNode("text", input.position, input.index);
  const params = node.data.params as WorkflowTextParams;

  return {
    ...node,
    id: input.id,
    selected: true,
    data: {
      ...node.data,
      title: input.title,
      eyebrow: "一键详情页",
      status: "ready",
      params: {
        ...params,
        prompt: input.prompt,
        mode: "script",
        textBoxWidth: input.width ?? 560,
        textBoxHeight: input.height ?? 260,
      },
    },
  };
}

function getDisplaySizeForAspectRatio(aspectRatio: string, width = 220, explicitHeight?: number) {
  if (explicitHeight && explicitHeight > 0) {
    return { width, height: explicitHeight };
  }

  const match = aspectRatio.match(/^\s*(\d+)\s*:\s*(\d+)\s*$/);
  if (!match) return { width, height: Math.round((width * 16) / 9) };

  const ratioWidth = Number(match[1]);
  const ratioHeight = Number(match[2]);
  if (!Number.isFinite(ratioWidth) || !Number.isFinite(ratioHeight) || ratioWidth <= 0 || ratioHeight <= 0) {
    return { width, height: Math.round((width * 16) / 9) };
  }

  return { width, height: Math.round((width * ratioHeight) / ratioWidth) };
}

function createImageTemplateNode(input: {
  id: string;
  index: number;
  title: string;
  prompt: string;
  position: { x: number; y: number };
  aspectRatio?: string;
  resolution?: WorkflowImageParams["resolution"];
  eyebrow?: string;
  role?: string;
  detailPageScreen?: Record<string, unknown>;
  displayImageWidth?: number;
  displayImageHeight?: number;
}): WorkflowCanvasNode {
  const node = createWorkflowNode("image", input.position, input.index);
  const params = node.data.params as WorkflowImageParams;
  const aspectRatio = input.aspectRatio ?? "9:16";
  const displaySize = getDisplaySizeForAspectRatio(
    aspectRatio,
    input.displayImageWidth ?? 220,
    input.displayImageHeight
  );

  return {
    ...node,
    id: input.id,
    selected: true,
    data: {
      ...node.data,
      title: input.title,
      eyebrow: input.eyebrow ?? "详情页出图",
      ...(input.role ? { workflowRole: input.role } : {}),
      ...(input.detailPageScreen ? { detailPageScreen: input.detailPageScreen } : {}),
      status: "ready",
      params: {
        ...params,
        prompt: input.prompt,
        model: input.role === DETAIL_PAGE_STITCH_WORKFLOW_ROLE ? "local-stitch" : "gpt-image-2",
        aspectRatio,
        resolution: input.resolution ?? "1k",
        quality: "high",
        displayImageWidth: displaySize.width,
        displayImageHeight: displaySize.height,
      },
    },
  };
}

function createProductReferenceNode(input: {
  id: string;
  index: number;
  title: string;
  imageUrl?: string;
  imageName?: string;
  position: { x: number; y: number };
}) {
  const node = createWorkflowNode("image", input.position, input.index);
  const params = node.data.params as WorkflowImageParams;

  return {
    ...node,
    id: input.id,
    selected: true,
    data: {
      ...node.data,
      title: input.title || "产品白底图",
      eyebrow: "产品参考图",
      status: input.imageUrl ? "success" : "idle",
      params: {
        ...params,
        prompt: "通用一键详情页的产品白底参考图。后续所有详情页图片都会引用它来保持产品主体一致。",
        sourceKind: input.imageUrl ? "upload" : undefined,
        sourceImageUrl: input.imageUrl ?? "",
        sourceImageName: input.imageName ?? input.title,
        aspectRatio: "1:1",
        quality: "high",
      },
    },
  } satisfies WorkflowCanvasNode;
}

function createProductPlaceholderNode(input: {
  id: string;
  index: number;
  position: { x: number; y: number };
}) {
  const node = createWorkflowNode("image", input.position, input.index);
  const params = node.data.params as WorkflowImageParams;

  return {
    ...node,
    id: input.id,
    selected: true,
    data: {
      ...node.data,
      title: "产品白底图",
      eyebrow: "上传产品图",
      status: "idle",
      params: {
        ...params,
        prompt: "把产品白底图上传或拖入这个节点。第 1 张母版和后续所有详情页图都会引用它作为产品身份参考。",
        aspectRatio: "1:1",
        quality: "high",
      },
    },
  } satisfies WorkflowCanvasNode;
}

function buildScreenPromptNodePrompt(input: {
  screenIndex: number;
  screenCount: number;
  screen: DetailScreenDefinition;
  promptFolder: string;
  sellingPoints: string;
  designStyle: string;
  analysisSummary: string;
  aspectRatio: string;
  resolution: WorkflowImageParams["resolution"];
}) {
  const referenceRule =
    input.screenIndex === 1
      ? "上游输入：产品白底图 + 当前提示词。输出结果是整套详情页的首屏海报母版。"
      : "上游输入：产品白底图 + 第 1 张海报母版图 + 当前提示词。产品白底图锁定产品外观，海报母版统一视觉风格。";

  return [
    `${input.screen.title}`,
    "",
    referenceRule,
    "",
    `实际生成提示词来源：tishici/${input.promptFolder}/${input.screenIndex}.txt`,
    `当前屏目标：${input.screen.goal}`,
    `图片比例：${input.aspectRatio}`,
    `图片分辨率：${input.resolution.toUpperCase()}`,
    `图片总数：${input.screenCount}`,
    input.sellingPoints ? `商品卖点：${input.sellingPoints}` : "商品卖点：由内置一键详情提示词自动处理。",
    input.designStyle ? `设计风格：${input.designStyle}` : "设计风格：由内置一键详情提示词自动适配。",
    "",
    "生成时会由 /api/generate-screen 读取对应 tishici 提示词，并替换比例、分辨率、图片数量、当前屏号、卖点和设计风格等占位符。",
  ]
    .filter(Boolean)
    .join("\n");
}

function buildScreenImagePrompt(input: {
  screenIndex: number;
  screen: DetailScreenDefinition;
}) {
  if (input.screenIndex === 1) {
    return [
      "生成详情页第 1 张：首屏海报母版。",
      "必须参考产品白底图保持产品主体、结构、颜色、Logo、材质和关键外观一致。",
      "这张图用于确定后续详情页的统一视觉方向。",
    ].join("\n");
  }

  return [
    `生成详情页第 ${input.screenIndex} 张：${input.screen.title}。`,
    "必须同时参考产品白底图和第 1 张海报母版图。",
    "产品白底图负责产品外观一致，海报母版图负责延续整体视觉风格，当前提示词负责本屏内容。",
  ].join("\n");
}

function buildDetailPageWorkflowTemplate(input: {
  basePosition: { x: number; y: number };
  existingNodeCount: number;
  productNodes?: WorkflowCanvasNode[];
  productImageReferences?: UniversalDetailPageImageReference[];
  analysisSummary: string;
  sellingPoints: string;
  designStyle: string;
  aspectRatio: string;
  resolution: WorkflowImageParams["resolution"];
  imageCount: number;
  includeDetailRoles: boolean;
  materializeProductReferences: boolean;
  showPromptNodes: boolean;
  showInputReferenceEdges: boolean;
}): UniversalDetailPageWorkflowTemplate {
  const timestamp = Date.now();
  const baseX = input.basePosition.x;
  const baseY = input.basePosition.y;
  let nodeIndex = input.existingNodeCount;
  let edgeIndex = 0;

  const nodes: WorkflowCanvasNode[] = [];
  const edges: WorkflowCanvasEdge[] = [];
  const createdNodeIds: string[] = [];
  const existingProductNodes = input.productNodes ?? [];
  const productNodeIds: string[] = existingProductNodes.map((node) => node.id);
  const productImageUrls = (input.productImageReferences ?? [])
    .map((reference) => reference.imageUrl?.trim())
    .filter((url): url is string => Boolean(url));

  if (input.materializeProductReferences && productNodeIds.length === 0) {
    const productRefs = input.productImageReferences?.length
      ? input.productImageReferences
      : [{ title: "产品白底图" }];

    productRefs.forEach((reference, index) => {
      const productNodeId = reference.nodeId ?? createTemplateId("detail-product", timestamp, nodeIndex);
      const productNode = createProductReferenceNode({
        id: productNodeId,
        index: nodeIndex,
        title: reference.title || `产品参考图 ${index + 1}`,
        imageUrl: reference.imageUrl,
        imageName: reference.imageName,
        position: { x: baseX, y: baseY + index * 280 },
      });
      nodes.push(productNode);
      productNodeIds.push(productNode.id);
      createdNodeIds.push(productNode.id);
      nodeIndex += 1;
    });
  }

  if (input.materializeProductReferences && productNodeIds.length === 0) {
    const productNodeId = createTemplateId("detail-product", timestamp, nodeIndex);
    const productNode = createProductPlaceholderNode({
      id: productNodeId,
      index: nodeIndex,
      position: { x: baseX, y: baseY },
    });
    nodes.push(productNode);
    productNodeIds.push(productNode.id);
    createdNodeIds.push(productNode.id);
    nodeIndex += 1;
  }

  const promptFolder = getPromptFolderLabel(input);
  const screenCount = normalizeScreenCount(input.imageCount);
  const screenDefinitions = DETAIL_SCREEN_DEFINITIONS.slice(0, screenCount);
  const screenImageNodeIds: string[] = [];
  const rowGap = 460;
  const promptX = baseX + 360;
  const imageX = input.showPromptNodes ? baseX + 920 : baseX;

  screenDefinitions.forEach((screen, index) => {
    const screenNumber = index + 1;
    const rowY = baseY + index * rowGap;
    let screenPromptNodeId = "";

    if (input.showPromptNodes) {
      screenPromptNodeId = createTemplateId("detail-screen-prompt", timestamp, nodeIndex);
      const screenPromptNode = createTextTemplateNode({
        id: screenPromptNodeId,
        index: nodeIndex,
        title: `${screen.title} 提示词`,
        prompt: buildScreenPromptNodePrompt({
          screenIndex: screenNumber,
          screenCount,
          screen,
          promptFolder,
          sellingPoints: input.sellingPoints,
          designStyle: input.designStyle,
          analysisSummary: input.analysisSummary,
          aspectRatio: input.aspectRatio,
          resolution: input.resolution,
        }),
        position: { x: promptX, y: rowY },
        width: 520,
        height: 300,
      });
      nodes.push(screenPromptNode);
      createdNodeIds.push(screenPromptNode.id);
      nodeIndex += 1;
    }

    const screenImageNodeId = createTemplateId("detail-screen-image", timestamp, nodeIndex);
    const screenImageNode = createImageTemplateNode({
      id: screenImageNodeId,
      index: nodeIndex,
      title: `${screen.title} 出图`,
      prompt: buildScreenImagePrompt({ screenIndex: screenNumber, screen }),
      position: { x: imageX, y: rowY - 44 },
      aspectRatio: input.aspectRatio,
      resolution: input.resolution,
      role: input.includeDetailRoles ? DETAIL_PAGE_SCREEN_WORKFLOW_ROLE : undefined,
      detailPageScreen: input.includeDetailRoles
        ? {
            screenIndex: screenNumber,
            screenTitle: screen.title,
            screenGoal: screen.goal,
            imageCount: screenCount,
            aspectRatio: input.aspectRatio,
            resolution: input.resolution,
            sellingPoints: input.sellingPoints,
            designStyle: input.designStyle,
            analysisSummary: input.analysisSummary,
            productNodeIds,
            productImageUrls,
            posterNodeId: screenNumber > 1 ? screenImageNodeIds[0] : undefined,
          }
        : undefined,
    });
    nodes.push(screenImageNode);
    createdNodeIds.push(screenImageNode.id);
    screenImageNodeIds.push(screenImageNode.id);
    nodeIndex += 1;

    if (input.showPromptNodes && screenPromptNodeId) {
      edges.push(createWorkflowEdge(screenPromptNodeId, screenImageNodeId, timestamp, edgeIndex++));
    }

    if (input.showInputReferenceEdges) {
      for (const productNodeId of productNodeIds) {
        edges.push(createWorkflowEdge(productNodeId, screenImageNodeId, timestamp, edgeIndex++));
      }
      if (screenNumber > 1 && screenImageNodeIds[0]) {
        edges.push(createWorkflowEdge(screenImageNodeIds[0], screenImageNodeId, timestamp, edgeIndex++));
      }
    }
  });

  const stitchNodeId = createTemplateId("detail-long-stitch", timestamp, nodeIndex);
  const stitchNode = createImageTemplateNode({
    id: stitchNodeId,
    index: nodeIndex,
    title: "详情页长图拼接节点",
    eyebrow: "长图拼接",
    prompt: "接收上游详情页单屏图片，按照从上到下的节点顺序自动拼接成完整详情页长图。",
    position: { x: imageX + 460, y: baseY - 44 },
    aspectRatio: input.aspectRatio,
    resolution: input.resolution,
    role: DETAIL_PAGE_STITCH_WORKFLOW_ROLE,
    displayImageWidth: 260,
    displayImageHeight: Math.max(520, Math.min(960, screenCount * 140)),
  });
  nodes.push(stitchNode);
  createdNodeIds.push(stitchNode.id);
  nodeIndex += 1;

  screenImageNodeIds.forEach((screenImageNodeId) => {
    edges.push(createWorkflowEdge(screenImageNodeId, stitchNodeId, timestamp, edgeIndex++));
  });

  return {
    name: "通用一键详情页工作流",
    productNodeId: productNodeIds[0] ?? "",
    nodes: syncNodeReferencesWithEdges(nodes, edges),
    edges,
    createdNodeIds,
    screenImageNodeIds,
    stitchNodeId,
  };
}

export function createOneClickDetailPageWorkflowTemplate(
  input: CreateOneClickDetailPageWorkflowInput
): OneClickDetailPageWorkflowTemplate {
  const template = buildDetailPageWorkflowTemplate({
    basePosition: input.basePosition,
    existingNodeCount: input.existingNodeCount,
    productNodes: input.productNode ? [input.productNode] : undefined,
    analysisSummary: "",
    sellingPoints: "",
    designStyle: "",
    aspectRatio: "9:16",
    resolution: "1k",
    imageCount: DETAIL_PAGE_MAX_SCREEN_COUNT,
    includeDetailRoles: true,
    materializeProductReferences: true,
    showPromptNodes: true,
    showInputReferenceEdges: true,
  });

  return {
    name: "一键详情页工作流",
    productNodeId: template.productNodeId,
    nodes: template.nodes,
    edges: template.edges,
    createdNodeIds: template.createdNodeIds,
  };
}

export function createUniversalDetailPageWorkflowTemplate(
  input: UniversalDetailPageWorkflowInput
): UniversalDetailPageWorkflowTemplate {
  return buildDetailPageWorkflowTemplate({
    ...input,
    includeDetailRoles: true,
    materializeProductReferences: false,
    showPromptNodes: false,
    showInputReferenceEdges: false,
  });
}
