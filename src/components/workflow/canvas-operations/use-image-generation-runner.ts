import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { CanvasSelectionSnapshot, CanvasSnapshot } from "../canvas-history";
import { historyService } from "../asset-history-service";
import type { AgentToolExecutionResult } from "../agent/agent-types";
import {
  buildImageGenerationCommandEmptyPromptWarningStatePatch,
  buildImageGenerationCommandFailureHistoryPatch,
  buildImageGenerationCommandFailureStatePatch,
  buildImageGenerationCommandHistoryParams,
  buildImageGenerationCommandResolvedModelImagesDiagnostics,
  buildImageGenerationCommandRequestParams,
  buildImageGenerationCommandRunningHistoryItem,
  buildImageGenerationCommandRunningStatePatch,
  buildImageGenerationCommandSuccessHistoryWriteRequests,
  buildImageGenerationCommandSuccessOperation,
  executeImageGenerationCommand,
} from "../generation/image-generation-command-executor";
import { collectGenerationContext, type GenerationContext } from "@/lib/workflow-agent/generation-context-collector";
import type {
  WorkflowArtifact,
  WorkflowCanvasAssetRef,
  WorkflowCanvasEdge,
  WorkflowCanvasGroup,
  WorkflowCanvasNode,
  WorkflowImageParams,
  WorkflowModal,
  WorkflowNodeRunHistoryEntry,
} from "../workflow-types";

type CreateCanvasSnapshot = (
  nodes: WorkflowCanvasNode[],
  edges: WorkflowCanvasEdge[],
  selection: CanvasSelectionSnapshot,
  canvasGroups?: WorkflowCanvasGroup[],
  canvasAssetRefs?: WorkflowCanvasAssetRef[]
) => CanvasSnapshot;

type ImageGenerationRunnerOptions = {
  nodes?: WorkflowCanvasNode[];
};

type RunImageGenerationCallback = (
  node: WorkflowCanvasNode,
  options?: ImageGenerationRunnerOptions
) => Promise<AgentToolExecutionResult | void> | AgentToolExecutionResult | void;

type RunLongImageStitchCallback = (
  node: WorkflowCanvasNode,
  options?: { nodes?: WorkflowCanvasNode[]; edges?: WorkflowCanvasEdge[] }
) => Promise<AgentToolExecutionResult | void> | AgentToolExecutionResult | void;

type ReadImageDimensions = (imageUrl: string) => Promise<{ width?: number; height?: number }>;
type ResolveModelImageUrl = (url: string) => Promise<string>;
type UpsertNodeArtifact = (artifacts: WorkflowArtifact[], artifact: WorkflowArtifact) => WorkflowArtifact[];
type UpsertNodeHistoryEntry = (
  history: WorkflowNodeRunHistoryEntry[],
  entry: WorkflowNodeRunHistoryEntry
) => WorkflowNodeRunHistoryEntry[];
type UpdateNodeOutputArtifacts = (
  outputs: WorkflowCanvasNode["data"]["outputs"],
  outputId: string,
  artifactIds: string[]
) => WorkflowCanvasNode["data"]["outputs"];
type LogWorkflowImageGenerationDiagnostics = (input: {
  nodeId: string;
  toolCallTargetNodeId: string;
  promptLength: number;
  diagnostics: GenerationContext["diagnostics"];
  imageUrls: string[];
  finalImageUrls: string[];
  usedOptionsNodes: boolean;
  optionsNodesCount: number;
  stateNodesCount: number;
  targetNodeExistsInOptionsNodes: boolean;
  targetNodeExistsInStateNodes: boolean;
  referencesResolvedFromOptionsNodes: boolean;
}) => void;

type UseImageGenerationRunnerOptions = {
  activeCanvasId: string;
  activeModal: WorkflowModal;
  nodes: WorkflowCanvasNode[];
  edges: WorkflowCanvasEdge[];
  imageGenerationControllersRef: MutableRefObject<globalThis.Map<string, AbortController>>;
  createCanvasSnapshotRef: MutableRefObject<CreateCanvasSnapshot>;
  getCurrentCanvasSnapshot: () => CanvasSnapshot;
  applyCanvasStateChange: (label: string, after: CanvasSnapshot, before?: CanvasSnapshot) => void;
  clearHistoryListCache: () => void;
  refreshHistory: (options?: { force?: boolean; append?: boolean }) => Promise<void>;
  showNotice: (message: string) => void;
  setNodes: Dispatch<SetStateAction<WorkflowCanvasNode[]>>;
  isDetailPageScreenNode: (node: WorkflowCanvasNode) => boolean;
  isDetailPageStitchNode: (node: WorkflowCanvasNode) => boolean;
  runDetailPageScreenGeneration: RunImageGenerationCallback;
  runLongImageStitch: RunLongImageStitchCallback;
  buildCancelledGenerationError: () => Error;
  isCancelledGenerationError: (error: unknown) => boolean;
  getImageNodeRestingStatus: (node: WorkflowCanvasNode) => WorkflowCanvasNode["data"]["status"];
  normalizeWorkflowRunErrorMessage: (error: unknown, fallback: string) => string;
  getImageModelId: (model: string) => string;
  getImageModelConfigId: (model: string) => string | undefined;
  resolveModelImageUrl: ResolveModelImageUrl;
  readImageDimensions: ReadImageDimensions;
  trackAssetObjectUrl: (url: string) => string;
  upsertNodeArtifact: UpsertNodeArtifact;
  upsertNodeHistoryEntry: UpsertNodeHistoryEntry;
  updateNodeOutputArtifacts: UpdateNodeOutputArtifacts;
  logWorkflowImageGenerationDiagnostics: LogWorkflowImageGenerationDiagnostics;
};

export function useImageGenerationRunner({
  activeCanvasId,
  activeModal,
  nodes,
  edges,
  imageGenerationControllersRef,
  createCanvasSnapshotRef,
  getCurrentCanvasSnapshot,
  applyCanvasStateChange,
  clearHistoryListCache,
  refreshHistory,
  showNotice,
  setNodes,
  isDetailPageScreenNode,
  isDetailPageStitchNode,
  runDetailPageScreenGeneration,
  runLongImageStitch,
  buildCancelledGenerationError,
  isCancelledGenerationError,
  getImageNodeRestingStatus,
  normalizeWorkflowRunErrorMessage,
  getImageModelId,
  getImageModelConfigId,
  resolveModelImageUrl,
  readImageDimensions,
  trackAssetObjectUrl,
  upsertNodeArtifact,
  upsertNodeHistoryEntry,
  updateNodeOutputArtifacts,
  logWorkflowImageGenerationDiagnostics,
}: UseImageGenerationRunnerOptions) {
  const runImageGeneration = useCallback(
    async (node: WorkflowCanvasNode, options?: ImageGenerationRunnerOptions) => {
      if (node.data.kind !== "image") return;

      if (isDetailPageScreenNode(node)) {
        return runDetailPageScreenGeneration(node, options);
      }

      if (isDetailPageStitchNode(node)) {
        return runLongImageStitch(node, { nodes: options?.nodes, edges });
      }

      const contextNodes = options?.nodes ?? nodes;
      const usedOptionsNodes = Boolean(options?.nodes);
      const stateTargetNode = nodes.find((currentNode) => currentNode.id === node.id) ?? null;
      const optionsTargetNode = options?.nodes?.find((currentNode) => currentNode.id === node.id) ?? null;
      const generationTargetNode = contextNodes.find((currentNode) => currentNode.id === node.id) ?? node;
      const generationContext = collectGenerationContext({
        targetNodeId: generationTargetNode.id,
        nodes: contextNodes,
        edges,
        maxReferenceDepth: 1,
      });
      const imageParams = generationTargetNode.data.params as WorkflowImageParams;
      const prompt = generationContext.finalPrompt;
      const resolvedImageUrls = generationContext.imageUrls;
      const inputArtifactIds = generationContext.inputArtifactIds;
      const runId = `run-${generationTargetNode.id}-${Date.now()}`;
      const startedAt = new Date().toISOString();
      if (!prompt) {
        const diag = generationContext.diagnostics;
        const refTextCount = diag.referencedTextPromptCount;
        const refImageCount = diag.referencedImageCount;
        const directRefCount = diag.directReferenceCount;

        let detail = "";
        if (directRefCount === 0) {
          detail = "没有检测到任何上游引用。请确保已从上游节点连线到当前节点。";
        } else if (refTextCount === 0 && refImageCount > 0) {
          detail = "上游有图片节点引用，但没有文本提示词。请在当前节点填写描述，或接入带内容的文本节点。";
        } else {
          detail = `检测到 ${refTextCount} 条文本引用、${refImageCount} 条图片引用，但合并后的提示词为空。请检查上游节点内容。`;
        }

        console.warn("[workflow-canvas] empty prompt diagnostic", {
          directRefCount,
          refTextCount,
          refImageCount,
          skippedRefCount: diag.skippedReferenceCount,
          warnings: diag.warnings,
          finalPromptSections: diag.finalPromptSectionCount,
          hasRefInstruction: diag.hasReferenceInstruction,
        });

        const { patchNodes: patchEmptyPromptWarningNodes } =
          buildImageGenerationCommandEmptyPromptWarningStatePatch({
            targetNodeId: generationTargetNode.id,
          });
        setNodes(patchEmptyPromptWarningNodes);
        const message = `Image 节点需要先填写生成描述，或接入带内容的文本节点。${detail ? `\n${detail}` : ""}`;
        showNotice(message);
        throw new Error(message);
      }

      const generationBeforeSnapshot = getCurrentCanvasSnapshot();
      const abortController = new AbortController();
      const throwIfGenerationCancelled = () => {
        if (abortController.signal.aborted) {
          throw buildCancelledGenerationError();
        }
      };
      imageGenerationControllersRef.current.set(generationTargetNode.id, abortController);

      const { patchNodes: patchRunningNodes } = buildImageGenerationCommandRunningStatePatch({
        targetNodeId: generationTargetNode.id,
        runId,
        startedAt,
        inputArtifactIds,
        runningHistoryMessage: "图片生成中",
        adapters: {
          runningStateBuilderAdapter: {
            kind: "running-state-builder",
            canBuildRunningStatePatch: true,
            upsertNodeHistoryEntry,
          },
        },
      });
      setNodes(patchRunningNodes);
      showNotice("图片生成中，正在调用出图模型。");
      const historySource = resolvedImageUrls.length ? "image_to_image" : "text_to_image";
      const { historyParams } = buildImageGenerationCommandHistoryParams({
        imageParams,
        referenceImageCount: resolvedImageUrls.length,
      });
      const { payload: runningHistoryItemPayload } = buildImageGenerationCommandRunningHistoryItem({
        activeCanvasId,
        targetNode: generationTargetNode,
        imageParams,
        prompt,
        runId,
        historySource,
        historyParams,
      });
      let primaryHistoryId: string | null = null;
      let historyStartedAt = startedAt;

      try {
        const runningHistory = await historyService.createHistoryItem(runningHistoryItemPayload);
        primaryHistoryId = runningHistory.id;
        historyStartedAt = runningHistory.createdAt;
        clearHistoryListCache();
        if (activeModal === "history") void refreshHistory({ force: true });
      } catch {
        primaryHistoryId = null;
      }

      try {
        const { requestParams } = buildImageGenerationCommandRequestParams({
          imageParams,
          referenceImageSize: generationContext.referencedImages[0],
          model: imageParams.providerId ? imageParams.model : getImageModelId(imageParams.model),
          providerId: imageParams.providerId,
          modelConfigId: imageParams.providerId ? undefined : getImageModelConfigId(imageParams.model),
        });
        const { successPayload } = await executeImageGenerationCommand({
          activeCanvasId,
          targetNode: generationTargetNode,
          imageParams,
          prompt,
          referenceImageUrls: resolvedImageUrls,
          inputArtifactIds,
          runId,
          historySource,
          historyParams,
          ...requestParams,
          abortSignal: abortController.signal,
          throwIfCancelled: throwIfGenerationCancelled,
          onModelImagesResolved: (modelImageUrls) => {
            const resolvedModelImagesDiagnostics = buildImageGenerationCommandResolvedModelImagesDiagnostics({
              targetNodeId: generationTargetNode.id,
              requestTargetNodeId: node.id,
              prompt,
              diagnostics: generationContext.diagnostics,
              referenceImageUrls: resolvedImageUrls,
              modelImageUrls,
              usedOptionsNodes,
              optionsNodesCount: options?.nodes?.length ?? 0,
              stateNodesCount: nodes.length,
              targetNodeExistsInOptionsNodes: Boolean(optionsTargetNode),
              targetNodeExistsInStateNodes: Boolean(stateTargetNode),
              optionsTargetReferenceSourceNodeIds:
                optionsTargetNode?.data.references.map((reference) => reference.sourceNodeId) ?? [],
              stateTargetReferenceSourceNodeIds:
                stateTargetNode?.data.references.map((reference) => reference.sourceNodeId) ?? [],
              ...requestParams,
            });
            logWorkflowImageGenerationDiagnostics({
              ...resolvedModelImagesDiagnostics.workflowDiagnosticInput,
              toolCallTargetNodeId: resolvedModelImagesDiagnostics.workflowDiagnosticInput.requestTargetNodeId,
            });
            if (process.env.NODE_ENV === "development") {
              console.info("[image-debug] /api/ai/image request", resolvedModelImagesDiagnostics.debugRequestDiagnostic);
            }
            console.info("[workflow-canvas] Generating image", resolvedModelImagesDiagnostics.generatingDiagnostic);
          },
          onApiResponse: (diagnostic) => {
            console.info("[workflow-canvas] API response", diagnostic);
          },
          adapters: {
            modelImageAdapter: {
              kind: "model-image",
              canResolveModelImages: true,
              resolveModelImageUrl,
            },
            apiAdapter: {
              kind: "image-generation-api",
              canRequestImageGeneration: true,
            },
            resultAssetAdapter: {
              kind: "result-asset",
              canPrepareRemoteResultAsset: true,
              readImageDimensions,
              trackAssetObjectUrl,
            },
            successPayloadBuilderAdapter: {
              kind: "success-payload-builder",
              canBuildSuccessPayload: true,
            },
          },
        });

        const completedAt = new Date().toISOString();
        const { requests: successHistoryWriteRequests } = buildImageGenerationCommandSuccessHistoryWriteRequests({
          historyItemPayloads: successPayload.historyItemPayloads,
          primaryHistoryId,
        });
        await Promise.all(
          successHistoryWriteRequests.map(async (request) => {
            if (request.kind === "update") {
              return historyService.updateHistoryItem(request.historyId, request.patch);
            }

            return historyService.createHistoryItem(request.payload);
          })
        );
        clearHistoryListCache();
        if (activeModal === "history") void refreshHistory({ force: true });

        const liveCurrentSnapshot = getCurrentCanvasSnapshot();
        const currentSnapshot =
          usedOptionsNodes &&
          !liveCurrentSnapshot.nodes.some((currentNode) => currentNode.id === generationTargetNode.id)
            ? createCanvasSnapshotRef.current(
                contextNodes,
                liveCurrentSnapshot.edges,
                {
                  selectedNodeId: generationTargetNode.id,
                  selectedNodeIds: [generationTargetNode.id],
                  selectedEdgeIds: [],
                },
                liveCurrentSnapshot.canvasGroups,
                liveCurrentSnapshot.canvasAssetRefs
              )
            : liveCurrentSnapshot;
        const { operation } = buildImageGenerationCommandSuccessOperation({
          beforeSnapshot: generationBeforeSnapshot,
          currentSnapshot,
          targetNode: generationTargetNode,
          imageParams,
          prompt,
          runId,
          historyStartedAt,
          completedAt,
          inputArtifactIds,
          successPayload,
          adapters: {
            successOperationBuilderAdapter: {
              kind: "success-operation-builder",
              canBuildSuccessOperation: true,
              createSnapshot: createCanvasSnapshotRef.current,
              upsertNodeArtifact,
              upsertNodeHistoryEntry,
              updateNodeOutputArtifacts,
            },
          },
        });

        if (!operation.targetAvailable) {
          return {
            nodeId: generationTargetNode.id,
            status: "success" as const,
            prompt,
            artifactIds: operation.artifactIds,
            generatedImageUrl: operation.generatedImageUrl,
            generatedCount: operation.generatedImageCount,
            historyId: primaryHistoryId,
          };
        }

        applyCanvasStateChange(operation.historyLabel, operation.afterSnapshot, operation.beforeSnapshot);
        showNotice(operation.noticeMessage);
        return {
          nodeId: generationTargetNode.id,
          status: "success" as const,
          prompt,
          artifactIds: operation.artifactIds,
          generatedImageUrl: operation.generatedImageUrl,
          generatedCount: operation.generatedImageCount,
          generatedNodeIds: operation.generatedNodeIds,
          historyId: primaryHistoryId,
        };
      } catch (error) {
        const message = normalizeWorkflowRunErrorMessage(error, "图片生成失败");
        const completedAt = new Date().toISOString();
        const cancelled = isCancelledGenerationError(error);
        const finalMessageSafe = cancelled ? "已取消图片生成。" : message;
        if (primaryHistoryId) {
          const { patch: failureHistoryPatch } = buildImageGenerationCommandFailureHistoryPatch({
            targetNode: generationTargetNode,
            cancelled,
            finalMessage: finalMessageSafe,
          });
          void historyService
            .updateHistoryItem(primaryHistoryId, failureHistoryPatch)
            .then(() => {
              clearHistoryListCache();
              if (activeModal === "history") void refreshHistory({ force: true });
            });
        }
        const { patchNodes: patchFailureNodes } = buildImageGenerationCommandFailureStatePatch({
          targetNodeId: generationTargetNode.id,
          runId,
          historyStartedAt,
          completedAt,
          inputArtifactIds,
          finalMessage: finalMessageSafe,
          cancelled,
          adapters: {
            failureStateBuilderAdapter: {
              kind: "failure-state-builder",
              canBuildFailureStatePatch: true,
              getRestingStatus: getImageNodeRestingStatus,
              upsertNodeHistoryEntry,
            },
          },
        });
        setNodes(patchFailureNodes);
        showNotice(finalMessageSafe);
        if (!cancelled) {
          throw error instanceof Error ? error : new Error(finalMessageSafe);
        }
      } finally {
        if (imageGenerationControllersRef.current.get(generationTargetNode.id) === abortController) {
          imageGenerationControllersRef.current.delete(generationTargetNode.id);
        }
      }
    },
    [
      activeCanvasId,
      activeModal,
      applyCanvasStateChange,
      buildCancelledGenerationError,
      clearHistoryListCache,
      createCanvasSnapshotRef,
      edges,
      getCurrentCanvasSnapshot,
      getImageModelConfigId,
      getImageModelId,
      getImageNodeRestingStatus,
      imageGenerationControllersRef,
      isCancelledGenerationError,
      isDetailPageScreenNode,
      isDetailPageStitchNode,
      logWorkflowImageGenerationDiagnostics,
      nodes,
      normalizeWorkflowRunErrorMessage,
      readImageDimensions,
      refreshHistory,
      resolveModelImageUrl,
      runDetailPageScreenGeneration,
      runLongImageStitch,
      setNodes,
      showNotice,
      trackAssetObjectUrl,
      updateNodeOutputArtifacts,
      upsertNodeArtifact,
      upsertNodeHistoryEntry,
    ]
  );

  return { runImageGeneration };
}
