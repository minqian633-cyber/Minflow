import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { logCodexDiagnostic, logCodexDiagnosticDuration } from "@/lib/codex-sidecar/codex-diagnostics";
import { historyService } from "../asset-history-service";
import type { CodexApiImageGenerationRequest } from "../agent/use-codex-sidecar-agent";
import type { CanvasSelectionSnapshot, CanvasSnapshot } from "../canvas-history";
import { readImageDimensions, uploadWorkflowStableImageSource, type StableWorkflowImageUploadResult } from "../canvas-interactions/canvas-image-input-helpers";
import { createWorkflowAssetObjectUrl, storeWorkflowImageUrl } from "../workflow-storage";
import type {
  WorkflowCanvasAssetRef,
  WorkflowCanvasEdge,
  WorkflowCanvasGroup,
  WorkflowCanvasNode,
  WorkflowModal,
} from "../workflow-types";
import {
  buildCodexApiImageCanvasPayload,
  buildCodexApiImageGeneratedResult,
} from "./codex-api-image-payload-helpers";
import { getImageCountForRequest } from "./image-generation-request-helpers";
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
        const aspectRatio = typeof settings.aspectRatio === "string" && settings.aspectRatio.includes(":") ? settings.aspectRatio : "1:1";
        const resolution = settings.resolution ?? "1k";
        const quality = settings.quality ?? "medium";
        const count = getImageCountForRequest(settings.multiplier ?? "1x");
        const imageAttachments = (request.attachments ?? []).filter((attachment) => attachment.type === "image");
        const selectedAttachments =
          request.referenceImageIndexes && request.referenceImageIndexes.length > 0
            ? request.referenceImageIndexes.flatMap((index) => imageAttachments[index - 1] ?? [])
            : imageAttachments;
        const referenceImageUrls = selectedAttachments
          .map((attachment) => (typeof attachment.imageUrl === "string" ? attachment.imageUrl.trim() : ""))
          .filter((url): url is string => Boolean(url));
        const modelImageUrls = await Promise.all(referenceImageUrls.map((url) => resolveModelImageUrl(url)));
        const requestPreparedAt = Date.now();
        logCodexDiagnosticDuration(request.diagnosticTraceId, "canvas.api_image.prepared", runStartedAt, {
          runId,
          mode: modelImageUrls.length > 0 ? "image_to_image" : "text_to_image",
          referenceImages: modelImageUrls.length,
          count,
          ratio: aspectRatio,
          resolution,
          model: getImageModelId(modelName),
        });
        console.info("[codex-api-image] request prepared", {
          runId,
          mode: modelImageUrls.length > 0 ? "image_to_image" : "text_to_image",
          count,
          ratio: aspectRatio,
          resolution,
          model: getImageModelId(modelName),
          prepareMs: requestPreparedAt - runStartedAt,
        });

        const response = await fetch("/api/ai/image", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          signal: request.signal,
          body: JSON.stringify({
            prompt,
            ratio: aspectRatio,
            resolution,
            quality,
            count,
            imageUrls: modelImageUrls,
            model: getImageModelId(modelName),
            modelConfigId: getImageModelConfigId(modelName),
          }),
        });
        const apiRespondedAt = Date.now();
        logCodexDiagnosticDuration(request.diagnosticTraceId, "canvas.api_image.api_responded", requestPreparedAt, {
          runId,
          ok: response.ok,
          status: response.status,
        });
        const payload = (await response.json().catch(() => ({}))) as { images?: Array<{ url?: unknown; metadata?: unknown }>; error?: unknown };
        if (!response.ok) {
          throw new Error(typeof payload.error === "string" ? payload.error : "API 出图失败。");
        }

        const generatedImageUrls = Array.from(
          new Set(
            payload.images
              ?.map((image) => image.url)
              .filter((url): url is string => typeof url === "string" && url.trim().length > 0)
              .map((url) => url.trim()) ?? []
          )
        );
        if (generatedImageUrls.length === 0) throw new Error("API 出图没有返回可用图片。");

        const generatedAt = Date.now();
        const generatedResults = await Promise.all(
          generatedImageUrls.map(async (url, index) => {
            const imageName = generatedImageUrls.length > 1 ? `codex-api-${generatedAt}-${index + 1}.png` : `codex-api-${generatedAt}.png`;
            const dimensions: { width?: number; height?: number } = await readImageDimensions(url).catch(() => ({}));
            let displayUrl = url;
            let artifactId: string | undefined;
            let stableImage: StableWorkflowImageUploadResult | null = null;

            try {
              const generatedBlob = await fetch(url, { signal: request.signal }).then((blobResponse) => blobResponse.blob());
              stableImage = await uploadWorkflowStableImageSource(generatedBlob, imageName);
              displayUrl = stableImage.imageUrl;
            } catch {
              try {
                const asset = await storeWorkflowImageUrl(url, imageName, dimensions, "generated");
                displayUrl = trackAssetObjectUrl(createWorkflowAssetObjectUrl(asset));
                artifactId = asset.id;
              } catch {
                displayUrl = url;
              }
            }

            return buildCodexApiImageGeneratedResult({
              dimensions,
              displayUrl,
              imageName,
              index,
              modelName,
              placeholderId: request.placeholderId,
              prompt,
              sourceUrl: url,
              stableImage,
              storedArtifactId: artifactId,
              totalCount: generatedImageUrls.length,
            });
          })
        );
        const assetsReadyAt = Date.now();
        logCodexDiagnosticDuration(request.diagnosticTraceId, "canvas.api_image.assets_ready", apiRespondedAt, {
          runId,
          images: generatedResults.length,
        });

        const firstGeneratedResult = generatedResults[0];
        if (!firstGeneratedResult) throw new Error("API 出图没有返回可用图片。");

        const before = getCurrentCanvasSnapshot();
        const placeholderNode = findCodexPlaceholderNode(before, request.placeholderId);
        if (!placeholderNode || placeholderNode.data.kind !== "image") {
          throw new Error("API 出图占位节点已不存在。");
        }

        const { nextNode } = buildCodexApiImageCanvasPayload({
          aspectRatio,
          generatedResults,
          modelName,
          multiplier: settings.multiplier ?? "1x",
          placeholderId: request.placeholderId,
          placeholderNode,
          prompt,
          quality,
          resolution,
          runId,
        });
        const nextNodes = before.nodes.map((currentNode): WorkflowCanvasNode =>
          currentNode.id === nextNode.id ? nextNode : { ...currentNode, selected: false }
        );
        const historyBefore = generationBeforeSnapshotByPlaceholderRef.current.get(request.placeholderId) ?? before;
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

        await Promise.all(
          generatedResults.map((result, index) =>
            historyService.createHistoryItem({
              canvasId: activeCanvasId,
              mediaType: "image",
              status: "success",
              source: modelImageUrls.length > 0 ? "image_to_image" : "text_to_image",
              title: generatedResults.length > 1 ? `${result.imageName} ${index + 1}` : result.imageName,
              url: result.sourceUrl,
              thumbnailUrl: result.sourceUrl,
              previewUrl: result.sourceUrl,
              nodeId: nextNode.id,
              runId,
              assetId: result.imageArtifactId ?? null,
              prompt,
              modelName,
              params: {
                source: "codex-api-image",
                resultNodeId: nextNode.id,
                outputArtifactId: result.artifact.id,
                codexPlaceholderId: request.placeholderId,
                aspectRatio,
                quality,
                resolution,
                multiplier: settings.multiplier ?? "1x",
                modelConfigId: getImageModelConfigId(modelName),
              },
              width: result.dimensions.width,
              height: result.dimensions.height,
            })
          )
        ).catch(() => undefined);
        clearHistoryListCache();
        if (activeModal === "history") void refreshHistory({ force: true });
        const canvasReadyAt = Date.now();
        logCodexDiagnosticDuration(request.diagnosticTraceId, "canvas.api_image.canvas_ready", runStartedAt, {
          runId,
          images: generatedResults.length,
          apiElapsedMs: apiRespondedAt - requestPreparedAt,
          assetElapsedMs: assetsReadyAt - apiRespondedAt,
          canvasElapsedMs: canvasReadyAt - assetsReadyAt,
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
          returnedCount: generatedResults.length,
        });
        return {
          imageUrl: firstGeneratedResult.displayUrl,
          imageName: firstGeneratedResult.imageName,
          nodeId: nextNode.id,
          artifactId: firstGeneratedResult.imageArtifactId,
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
