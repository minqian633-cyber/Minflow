import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { logCodexDiagnostic, logCodexDiagnosticDuration } from "@/lib/codex-sidecar/codex-diagnostics";
import { historyService } from "../asset-history-service";
import type { CodexApiImageGenerationRequest } from "../agent/use-codex-sidecar-agent";
import type { CanvasSelectionSnapshot, CanvasSnapshot } from "../canvas-history";
import { readImageDimensions } from "../canvas-interactions/canvas-image-input-helpers";
import {
  buildImageGenerationCommandRequestParams,
  buildImageGenerationCommandSuccessHistoryWriteRequests,
  executeImageGenerationCommand,
} from "../generation/image-generation-command-executor";
import { buildImageGenerationSuccessPayload } from "../generation/image-generation-operation";
import type {
  WorkflowCanvasAssetRef,
  WorkflowCanvasEdge,
  WorkflowCanvasGroup,
  WorkflowCanvasNode,
  WorkflowImageParams,
  WorkflowModal,
} from "../workflow-types";
import { loadWorkflowAssetObjectUrl } from "../workflow-storage";
import {
  addCodexApiImageMetadataToSuccessPayload,
  buildCodexApiImageCanvasPayload,
} from "./codex-api-image-payload-helpers";
import {
  findCodexPlaceholderNode,
  getCodexPlaceholderIdFromNode,
} from "./use-codex-image-placeholder-actions";
import { upsertNodeHistoryEntry } from "./workflow-node-result-helpers";

type CreateCanvasSnapshot = (
  nodes: WorkflowCanvasNode[],
  edges: WorkflowCanvasEdge[],
  selection: CanvasSelectionSnapshot,
  canvasGroups?: WorkflowCanvasGroup[],
  canvasAssetRefs?: WorkflowCanvasAssetRef[]
) => CanvasSnapshot;

type UseCodexApiImageGenerationRunnerOptions = {
  activeCanvasId: string;
  activeModal: WorkflowModal;
  generationBeforeSnapshotByPlaceholderRef: MutableRefObject<Map<string, CanvasSnapshot>>;
  createCanvasSnapshotRef: MutableRefObject<CreateCanvasSnapshot>;
  getCurrentCanvasSnapshot: () => CanvasSnapshot;
  applyCanvasStateChange: (label: string, after: CanvasSnapshot, before?: CanvasSnapshot) => void;
  clearHistoryListCache: () => void;
  refreshHistory: (options?: { force?: boolean; append?: boolean }) => Promise<void>;
  setNodes: Dispatch<SetStateAction<WorkflowCanvasNode[]>>;
  getImageModelId: (model: string) => string;
  getImageModelConfigId: (model: string) => string | undefined;
  getImageNodeRestingStatus: (node: WorkflowCanvasNode) => WorkflowCanvasNode["data"]["status"];
  isCancelledGenerationError: (error: unknown) => boolean;
  normalizeWorkflowRunErrorMessage: (error: unknown, fallback: string) => string;
  resolveModelImageUrl: (url: string) => Promise<string>;
  setAddMenuPosition: (position: null) => void;
  setReferenceMenu: (menu: null) => void;
  setCenter: (x: number, y: number, options: { zoom: number; duration: number }) => Promise<boolean> | void;
  getZoom: () => number;
  showNotice: (message: string) => void;
  trackAssetObjectUrl: (url: string) => string;
};

function getCodexApiImageAspectRatio(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : "1:1";
}

function readCodexReferenceImageSize(
  attachment: NonNullable<CodexApiImageGenerationRequest["attachments"]>[number]
) {
  const width = typeof attachment.width === "number" && Number.isFinite(attachment.width) && attachment.width > 0 ? attachment.width : undefined;
  const height = typeof attachment.height === "number" && Number.isFinite(attachment.height) && attachment.height > 0 ? attachment.height : undefined;
  return width && height ? { width, height } : undefined;
}

async function readCodexReferenceImageSizeFromUrl(imageUrl: string | undefined) {
  if (!imageUrl) return undefined;
  const dimensions: { width?: number; height?: number } = await readImageDimensions(imageUrl).catch(() => ({}));
  const width =
    typeof dimensions.width === "number" && Number.isFinite(dimensions.width) && dimensions.width > 0
      ? dimensions.width
      : undefined;
  const height =
    typeof dimensions.height === "number" && Number.isFinite(dimensions.height) && dimensions.height > 0
      ? dimensions.height
      : undefined;
  return width && height ? { width, height } : undefined;
}

function getCodexApiImageMultiplier(count: number | undefined, fallback: string) {
  if (typeof count !== "number" || !Number.isFinite(count)) return fallback;
  const normalizedCount = Math.min(8, Math.max(1, Math.floor(count)));
  return `${normalizedCount}x`;
}

async function getCodexApiAttachmentImageUrl(
  attachment: NonNullable<CodexApiImageGenerationRequest["attachments"]>[number],
  trackAssetObjectUrl: (url: string) => string
) {
  const imageUrl = typeof attachment.imageUrl === "string" ? attachment.imageUrl.trim() : "";
  if (imageUrl) return imageUrl;

  const artifactId = typeof attachment.artifactId === "string" ? attachment.artifactId.trim() : "";
  if (!artifactId) return "";

  const assetObjectUrl = await loadWorkflowAssetObjectUrl(artifactId).catch(() => null);
  return assetObjectUrl ? trackAssetObjectUrl(assetObjectUrl.url) : "";
}

export function useCodexApiImageGenerationRunner({
  activeCanvasId,
  activeModal,
  generationBeforeSnapshotByPlaceholderRef,
  createCanvasSnapshotRef,
  getCurrentCanvasSnapshot,
  applyCanvasStateChange,
  clearHistoryListCache,
  refreshHistory,
  setNodes,
  getImageModelId,
  getImageModelConfigId,
  getImageNodeRestingStatus,
  isCancelledGenerationError,
  normalizeWorkflowRunErrorMessage,
  resolveModelImageUrl,
  setAddMenuPosition,
  setReferenceMenu,
  setCenter,
  getZoom,
  showNotice,
  trackAssetObjectUrl,
}: UseCodexApiImageGenerationRunnerOptions) {
  const runCodexApiImageGeneration = useCallback(
    async (request: CodexApiImageGenerationRequest) => {
      const prompt = request.prompt.trim();
      if (!prompt) throw new Error("Codex API 出图缺少提示词。");
      request.throwIfCancelled?.();
      const runId = request.runId || `codex-api-${request.placeholderId}`;
      const runStartedAt = Date.now();
      logCodexDiagnostic(request.diagnosticTraceId, "canvas.api_image.start", {
        runId,
        placeholderId: request.placeholderId,
        promptLength: prompt.length,
        attachmentCount: request.attachments?.length ?? 0,
        imageAttachmentCount: request.attachments?.filter((attachment) => attachment.type === "image").length ?? 0,
      });

      try {
        const settings = request.imageGenerationSettings ?? {};
        const modelName = typeof settings.model === "string" && settings.model.trim() ? settings.model.trim() : "gpt-image-2";
        const providerId = typeof settings.providerId === "string" && settings.providerId.trim() ? settings.providerId.trim() : undefined;
        const requestModel = providerId ? modelName : getImageModelId(modelName);
        const requestModelConfigId = providerId ? undefined : getImageModelConfigId(modelName);
        const aspectRatio = getCodexApiImageAspectRatio(settings.aspectRatio);
        const resolution = settings.resolution ?? "1k";
        const quality = settings.quality ?? "high";
        // Agent output count is encoded by the Brain/Codex marker. A legacy
        // panel multiplier may still be present on persisted nodes, but it
        // must never become the fallback count for this Agent request.
        const multiplier = getCodexApiImageMultiplier(request.count, "1x");
        const imageAttachments = (request.attachments ?? []).filter((attachment) => attachment.type === "image");
        const selectedAttachments =
          request.referenceImageIndexes && request.referenceImageIndexes.length > 0
            ? request.referenceImageIndexes.flatMap((index) => imageAttachments[index - 1] ?? [])
            : imageAttachments;
        const referenceImageUrls = (
          await Promise.all(selectedAttachments.map((attachment) => getCodexApiAttachmentImageUrl(attachment, trackAssetObjectUrl)))
        ).filter((url): url is string => Boolean(url));
        const referenceImageSize =
          selectedAttachments.map(readCodexReferenceImageSize).find(Boolean) ??
          (await readCodexReferenceImageSizeFromUrl(referenceImageUrls[0]));

        const beforeRequest = getCurrentCanvasSnapshot();
        request.throwIfCancelled?.();
        const requestPlaceholderNode = findCodexPlaceholderNode(beforeRequest, request.placeholderId);
        if (!requestPlaceholderNode || requestPlaceholderNode.data.kind !== "image") {
          throw new Error("API 出图占位节点已不存在。");
        }

        const imageParams: WorkflowImageParams = {
          ...(requestPlaceholderNode.data.params as WorkflowImageParams),
          prompt,
          model: modelName,
          ...(providerId ? { providerId } : {}),
          aspectRatio,
          quality,
          resolution,
          multiplier,
        };
        const { requestParams } = buildImageGenerationCommandRequestParams({
          imageParams,
          referenceImageSize,
          model: requestModel,
          providerId,
          modelConfigId: requestModelConfigId,
        });
        const historySource = referenceImageUrls.length > 0 ? "image_to_image" : "text_to_image";
        const historyParams: Record<string, unknown> = {
          source: "codex-api-image",
          aspectRatio: requestParams.ratio,
          quality: requestParams.quality,
          resolution: requestParams.resolution,
          multiplier,
          referenceCount: referenceImageUrls.length,
          ...(providerId ? { providerId } : {}),
          ...(requestModelConfigId ? { modelConfigId: requestModelConfigId } : {}),
        };
        let modelImageUrls: string[] = [];
        let apiRespondedAt = Date.now();
        const requestPreparedAt = Date.now();
        logCodexDiagnosticDuration(request.diagnosticTraceId, "canvas.api_image.prepared", runStartedAt, {
          runId,
          mode: historySource,
          referenceImages: referenceImageUrls.length,
          count: requestParams.count,
          ratio: requestParams.ratio,
          referenceImageSize: referenceImageSize ? `${referenceImageSize.width}x${referenceImageSize.height}` : null,
          resolution: requestParams.resolution,
          model: requestModel,
          providerId,
        });
        console.info("[codex-api-image] request prepared", {
          runId,
          mode: historySource,
          count: requestParams.count,
          ratio: requestParams.ratio,
          resolution: requestParams.resolution,
          model: requestModel,
          prepareMs: requestPreparedAt - runStartedAt,
        });

        const { successPayload } = await executeImageGenerationCommand({
          activeCanvasId,
          targetNode: requestPlaceholderNode,
          imageParams,
          prompt,
          referenceImageUrls,
          inputArtifactIds: [],
          runId,
          historySource,
          historyParams,
          ...requestParams,
          abortSignal: request.signal,
          throwIfCancelled: () => {
            request.throwIfCancelled?.();
            if (request.signal?.aborted) throw new Error("API 出图已取消。");
          },
          onModelImagesResolved: (resolvedModelImageUrls) => {
            modelImageUrls = resolvedModelImageUrls;
            console.info("[codex-api-image] resolved reference images", {
              runId,
              referenceImages: resolvedModelImageUrls.length,
            });
          },
          onApiResponse: (diagnostic) => {
            apiRespondedAt = Date.now();
            logCodexDiagnosticDuration(request.diagnosticTraceId, "canvas.api_image.api_responded", requestPreparedAt, {
              runId,
              ok: diagnostic.ok,
              images: diagnostic.imagesCount,
              hasFirstImage: diagnostic.hasFirstImage,
            });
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
              buildSuccessPayload: (input) =>
                addCodexApiImageMetadataToSuccessPayload({
                  payload: buildImageGenerationSuccessPayload(input),
                  modelName,
                  placeholderId: request.placeholderId,
                  prompt,
                  historyParams,
                }),
            },
          },
        });
        const assetsReadyAt = Date.now();
        logCodexDiagnosticDuration(request.diagnosticTraceId, "canvas.api_image.assets_ready", apiRespondedAt, {
          runId,
          images: successPayload.generatedImageCount,
        });

        const firstGeneratedResult = successPayload.primaryResult;
        if (!firstGeneratedResult) throw new Error("API 出图没有返回可用图片。");
        request.throwIfCancelled?.();

        const before = getCurrentCanvasSnapshot();
        request.throwIfCancelled?.();
        const placeholderNode = findCodexPlaceholderNode(before, request.placeholderId);
        if (!placeholderNode || placeholderNode.data.kind !== "image") {
          throw new Error("API 出图占位节点已不存在。");
        }

        const { nextNode } = buildCodexApiImageCanvasPayload({
          aspectRatio: requestParams.ratio,
          modelName,
          multiplier,
          placeholderId: request.placeholderId,
          placeholderNode,
          prompt,
          providerId,
          quality: requestParams.quality,
          resolution: requestParams.resolution,
          runId,
          successPayload,
        });
        const nextNodes = before.nodes.map((currentNode): WorkflowCanvasNode =>
          currentNode.id === nextNode.id ? nextNode : { ...currentNode, selected: false }
        );
        const historyBefore = generationBeforeSnapshotByPlaceholderRef.current.get(request.placeholderId) ?? before;
        request.throwIfCancelled?.();
        generationBeforeSnapshotByPlaceholderRef.current.delete(request.placeholderId);
        applyCanvasStateChange(
          "Codex API 出图",
          createCanvasSnapshotRef.current(nextNodes, before.edges, {
            selectedNodeId: nextNode.id,
            selectedNodeIds: [nextNode.id],
            selectedEdgeIds: [],
          }),
          historyBefore
        );

        const { requests: successHistoryWriteRequests } = buildImageGenerationCommandSuccessHistoryWriteRequests({
          historyItemPayloads: successPayload.historyItemPayloads,
          primaryHistoryId: null,
        });
        await Promise.all(
          successHistoryWriteRequests.map((historyRequest) =>
            historyRequest.kind === "update"
              ? historyService.updateHistoryItem(historyRequest.historyId, historyRequest.patch)
              : historyService.createHistoryItem(historyRequest.payload)
          )
        ).catch(() => undefined);
        clearHistoryListCache();
        if (activeModal === "history") void refreshHistory({ force: true });
        const canvasReadyAt = Date.now();
        logCodexDiagnosticDuration(request.diagnosticTraceId, "canvas.api_image.canvas_ready", runStartedAt, {
          runId,
          images: successPayload.generatedImageCount,
          apiElapsedMs: apiRespondedAt - requestPreparedAt,
          assetElapsedMs: assetsReadyAt - apiRespondedAt,
          canvasElapsedMs: canvasReadyAt - assetsReadyAt,
          resolvedReferenceImages: modelImageUrls.length,
        });

        setAddMenuPosition(null);
        setReferenceMenu(null);
        window.requestAnimationFrame(() => {
          void setCenter(nextNode.position.x + 180, nextNode.position.y + 120, {
            zoom: Math.min(Math.max(getZoom(), 0.75), 1.15),
            duration: 320,
          });
        });
        showNotice("Codex API 出图已放到画布。");
        console.info("[codex-api-image] timing", {
          runId,
          apiMs: apiRespondedAt - requestPreparedAt,
          assetMs: assetsReadyAt - apiRespondedAt,
          canvasMs: canvasReadyAt - assetsReadyAt,
          totalMs: canvasReadyAt - runStartedAt,
          returnedCount: successPayload.generatedImageCount,
        });
        return {
          imageUrl: firstGeneratedResult.displayUrl,
          imageName: firstGeneratedResult.imageName,
          nodeId: nextNode.id,
          artifactId: firstGeneratedResult.imageArtifactId,
          mediaRef: firstGeneratedResult.mediaRef,
          width: firstGeneratedResult.dimensions.width,
          height: firstGeneratedResult.dimensions.height,
        };
      } catch (error) {
        const cancelled = request.signal?.aborted || isCancelledGenerationError(error);
        const message = cancelled ? "API 出图已取消。" : normalizeWorkflowRunErrorMessage(error, "API 出图失败。");
        const completedAt = new Date().toISOString();
        console.info("[codex-api-image] failed", {
          runId,
          status: cancelled ? "cancelled" : "failed",
          totalMs: Date.now() - runStartedAt,
        });
        logCodexDiagnosticDuration(request.diagnosticTraceId, "canvas.api_image.failed", runStartedAt, {
          runId,
          status: cancelled ? "cancelled" : "failed",
          error: message,
        });
        setNodes((current) =>
          current.map((currentNode) => {
            if (currentNode.data.kind !== "image" || getCodexPlaceholderIdFromNode(currentNode) !== request.placeholderId) return currentNode;
            return {
              ...currentNode,
              data: {
                ...currentNode.data,
                status: cancelled ? getImageNodeRestingStatus(currentNode) : "error",
                runningStartedAt: undefined,
                canCancelGeneration: false,
                history: upsertNodeHistoryEntry(currentNode.data.history ?? [], {
                  id: runId,
                  status: cancelled ? "cancelled" : "error",
                  startedAt:
                    typeof currentNode.data.runningStartedAt === "string" && currentNode.data.runningStartedAt
                      ? currentNode.data.runningStartedAt
                      : completedAt,
                  completedAt,
                  inputArtifactIds: [],
                  outputArtifactIds: [],
                  message,
                }),
                error: cancelled
                  ? undefined
                  : {
                      message,
                      code: "codex_api_image_failed",
                      at: completedAt,
                    },
              },
            };
          })
        );
        if (!cancelled) showNotice(message);
        throw error;
      }
    },
    [
      activeCanvasId,
      activeModal,
      applyCanvasStateChange,
      clearHistoryListCache,
      createCanvasSnapshotRef,
      generationBeforeSnapshotByPlaceholderRef,
      getCurrentCanvasSnapshot,
      getImageModelConfigId,
      getImageModelId,
      getImageNodeRestingStatus,
      getZoom,
      isCancelledGenerationError,
      normalizeWorkflowRunErrorMessage,
      refreshHistory,
      resolveModelImageUrl,
      setAddMenuPosition,
      setCenter,
      setNodes,
      setReferenceMenu,
      showNotice,
      trackAssetObjectUrl,
    ]
  );

  return { runCodexApiImageGeneration };
}
