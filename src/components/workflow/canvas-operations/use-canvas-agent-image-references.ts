"use client";

import { useCallback, useMemo, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { NodeMouseHandler } from "@xyflow/react";
import type { AgentComposerImageReference } from "../agent/agent-composer";
import type { AgentMessageAttachment } from "../agent/agent-types";
import { createCodexDiagnosticTraceId, logCodexDiagnostic } from "@/lib/codex-sidecar/codex-diagnostics";
import { resolveAgentUsableImage } from "@/lib/workflow-agent/agent-node-adapters";
import {
  getCodexReferenceImageUrlKind,
  hasReadableWorkflowImageAsset,
} from "./codex-reference-image-helpers";
import {
  applyWorkflowImageStableSourceToNode,
  ensureWorkflowImageStableSourceUrl,
} from "../workflow-image-source";
import { getWorkflowArtifactMediaRef } from "../workflow-data";
import type { WorkflowCanvasNode, WorkflowImageParams } from "../workflow-types";
import { getCodexPlaceholderIdFromNode } from "./use-codex-image-placeholder-actions";

type UseCanvasAgentImageReferencesParams = {
  nodes: WorkflowCanvasNode[];
  selectedNodeId: string | null;
  selectedNodeIds: string[];
  nodesRef: MutableRefObject<WorkflowCanvasNode[]>;
  setNodes: Dispatch<SetStateAction<WorkflowCanvasNode[]>>;
  setSelectedGroupId: Dispatch<SetStateAction<string | null>>;
};

const MAX_AGENT_SELECTED_IMAGE_REFERENCES = 6;

function getAgentImageReferenceMediaRef(node: WorkflowCanvasNode, artifactId?: string) {
  const imageArtifacts = (node.data.artifacts ?? []).filter((artifact) => artifact.kind === "image");
  if (artifactId) {
    const matchingArtifact = imageArtifacts.find((artifact) => artifact.id === artifactId);
    const mediaRef = getWorkflowArtifactMediaRef(matchingArtifact);
    if (mediaRef) return mediaRef;
  }

  for (const artifact of imageArtifacts) {
    const mediaRef = getWorkflowArtifactMediaRef(artifact);
    if (mediaRef) return mediaRef;
  }

  return undefined;
}

function buildAgentImageReference(node: WorkflowCanvasNode): AgentComposerImageReference | null {
  if (node.data.kind !== "image") return null;
  const usableImage = resolveAgentUsableImage(node);
  const params = (node.data.params ?? {}) as Partial<WorkflowImageParams>;
  const artifactId =
    usableImage?.artifactId ||
    params.sourceImageArtifactId ||
    (node.data.artifacts ?? []).find((artifact) => artifact.kind === "image")?.id ||
    (node.data.outputs ?? []).find((output) => output.kind === "image" && output.artifactIds.length > 0)?.artifactIds[0];
  const matchingArtifact = artifactId ? (node.data.artifacts ?? []).find((artifact) => artifact.id === artifactId) : undefined;
  return {
    nodeId: node.id,
    title: node.data.title || "Image",
    imageUrl: usableImage?.imageUrl,
    mediaRef: getAgentImageReferenceMediaRef(node, artifactId),
    artifactId,
    width: params.sourceImageWidth || matchingArtifact?.width,
    height: params.sourceImageHeight || matchingArtifact?.height,
  };
}

function findAgentImageAttachmentReferenceNode(
  attachment: AgentMessageAttachment,
  nodes: WorkflowCanvasNode[]
) {
  if (attachment.type !== "image") return null;
  const imageUrl = attachment.imageUrl?.trim();
  const artifactId = attachment.artifactId?.trim();
  const nodeId = attachment.nodeId?.trim() || attachment.id?.trim();
  const placeholderId = attachment.placeholderId?.trim();

  return nodes.find((node) => {
    if (node.data.kind !== "image") return false;
    if (nodeId && node.id === nodeId) return true;
    if (placeholderId && getCodexPlaceholderIdFromNode(node) === placeholderId) return true;

    const params = node.data.params as WorkflowImageParams;
    if (artifactId) {
      if (params.sourceImageArtifactId === artifactId) return true;
      if ((node.data.artifacts ?? []).some((artifact) => artifact.id === artifactId)) return true;
      if ((node.data.outputs ?? []).some((output) => output.artifactIds.includes(artifactId))) return true;
    }

    if (imageUrl) {
      if (params.sourceImageUrl === imageUrl || node.data.thumbnailUrl === imageUrl) return true;
      if ((node.data.artifacts ?? []).some((artifact) => artifact.url === imageUrl)) return true;
    }

    return false;
  }) ?? null;
}

export function useCanvasAgentImageReferences({
  nodes,
  selectedNodeId,
  selectedNodeIds,
  nodesRef,
  setNodes,
  setSelectedGroupId,
}: UseCanvasAgentImageReferencesParams) {
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [agentImageReferenceNodeIds, setAgentImageReferenceNodeIds] = useState<string[]>([]);
  const [agentImageReferencesPinned, setAgentImageReferencesPinned] = useState(false);
  const [agentImageReferencePanelActive, setAgentImageReferencePanelActive] = useState(false);
  const shouldResolveAgentImageReferences = assistantOpen || agentImageReferencesPinned;

  const validAgentImageReferenceNodeIds = useMemo(() => {
    if (!shouldResolveAgentImageReferences || agentImageReferenceNodeIds.length === 0) return [];

    const requestedNodeIds = new Set(agentImageReferenceNodeIds);
    const validNodeIds = new Set<string>();
    for (const node of nodes) {
      if (requestedNodeIds.has(node.id) && node.data.kind === "image") {
        validNodeIds.add(node.id);
      }
    }

    return agentImageReferenceNodeIds.filter((nodeId) => validNodeIds.has(nodeId));
  }, [agentImageReferenceNodeIds, nodes, shouldResolveAgentImageReferences]);

  const agentImageReferences = useMemo<AgentComposerImageReference[]>(() => {
    if (validAgentImageReferenceNodeIds.length === 0) return [];

    return validAgentImageReferenceNodeIds.flatMap((nodeId) => {
      const node = nodes.find((item) => item.id === nodeId);
      const reference = node ? buildAgentImageReference(node) : null;
      return reference ? [reference] : [];
    });
  }, [nodes, validAgentImageReferenceNodeIds]);

  const selectedAgentImageReferences = useMemo<AgentComposerImageReference[]>(() => {
    if (!assistantOpen) return [];
    const selectedIds = Array.from(new Set([selectedNodeId, ...selectedNodeIds].filter((nodeId): nodeId is string => Boolean(nodeId))));
    if (selectedIds.length === 0) return [];

    return selectedIds
      .flatMap((nodeId) => {
        const node = nodes.find((item) => item.id === nodeId);
        const reference = node ? buildAgentImageReference(node) : null;
        return reference ? [reference] : [];
      })
      .slice(0, MAX_AGENT_SELECTED_IMAGE_REFERENCES);
  }, [assistantOpen, nodes, selectedNodeId, selectedNodeIds]);

  const agentContextSelectedNodeIds = useMemo(() => {
    if (validAgentImageReferenceNodeIds.length === 0) return selectedNodeIds;
    return Array.from(new Set([...selectedNodeIds, ...validAgentImageReferenceNodeIds]));
  }, [selectedNodeIds, validAgentImageReferenceNodeIds]);

  const agentContextFocusedNodeId = useMemo(
    () => selectedNodeId ?? validAgentImageReferenceNodeIds[0] ?? null,
    [selectedNodeId, validAgentImageReferenceNodeIds]
  );

  const prepareAgentImageReferenceAttachments = useCallback(
    async (attachments: AgentMessageAttachment[]) => {
      if (!attachments.some((attachment) => attachment.type === "image")) return attachments;

      const currentNodes = nodesRef.current;
      let nextNodes = currentNodes;
      const preparedAttachments: AgentMessageAttachment[] = [];
      const diagnosticTraceId = createCodexDiagnosticTraceId("codex_ref");

      for (const attachment of attachments) {
        if (attachment.type !== "image") {
          preparedAttachments.push(attachment);
          continue;
        }

        const referenceNodeId = attachment.nodeId || attachment.id;
        const sourceNode = nextNodes.find((node) => node.id === referenceNodeId);
        if (!sourceNode || sourceNode.data.kind !== "image") {
          preparedAttachments.push({
            ...attachment,
            referenceStatus: "unreadable",
            referenceError: "Referenced image node was not found.",
          });
          logCodexDiagnostic(diagnosticTraceId, "canvas.references.image_prepare", {
            nodeId: referenceNodeId,
            result: "unreadable",
            reason: "node-not-found",
            hadInitialUrl: Boolean(attachment.imageUrl),
            initialUrlKind: getCodexReferenceImageUrlKind(attachment.imageUrl),
          });
          continue;
        }

        let stableSource: Awaited<ReturnType<typeof ensureWorkflowImageStableSourceUrl>> | null = null;
        let stableSourceError = "";
        try {
          stableSource = await ensureWorkflowImageStableSourceUrl(sourceNode);
          if (stableSource.changed) {
            const resolvedStableSource = stableSource;
            nextNodes = nextNodes.map((node) =>
              node.id === sourceNode.id ? applyWorkflowImageStableSourceToNode(node, resolvedStableSource) : node
            );
          }
        } catch (error) {
          stableSourceError = error instanceof Error ? error.message : "Failed to prepare stable image source.";
          stableSource = null;
        }

        const latestNode = nextNodes.find((node) => node.id === sourceNode.id) ?? sourceNode;
        const usableImage = resolveAgentUsableImage(latestNode);
        const latestParams = latestNode.data.params as WorkflowImageParams;
        const imageUrl = stableSource?.imageUrl || usableImage?.imageUrl || attachment.imageUrl;
        const artifactId =
          stableSource?.sourceImageArtifactId ||
          usableImage?.artifactId ||
          attachment.artifactId ||
          latestParams.sourceImageArtifactId;
        const mediaRef = stableSource?.mediaRef || getAgentImageReferenceMediaRef(latestNode, artifactId) || attachment.mediaRef;
        const hasReadableFallbackAsset = await hasReadableWorkflowImageAsset(artifactId);
        const hasReadableReference = Boolean(mediaRef || imageUrl || hasReadableFallbackAsset);
        preparedAttachments.push({
          ...attachment,
          nodeId: sourceNode.id,
          imageUrl,
          mediaRef,
          artifactId,
          width: stableSource?.sourceImageWidth || latestParams.sourceImageWidth || usableImage?.width || attachment.width,
          height: stableSource?.sourceImageHeight || latestParams.sourceImageHeight || usableImage?.height || attachment.height,
          referenceStatus: hasReadableReference ? "ready" : "unreadable",
          ...(hasReadableReference
            ? {}
            : { referenceError: stableSourceError || "Referenced image does not have a readable source." }),
        });
        logCodexDiagnostic(diagnosticTraceId, "canvas.references.image_prepare", {
          nodeId: sourceNode.id,
          result: hasReadableReference ? "ready" : "unreadable",
          stableSuccess: Boolean(stableSource?.imageUrl),
          stableChanged: stableSource?.changed ?? false,
          stableError: stableSourceError || null,
          hadInitialUrl: Boolean(attachment.imageUrl),
          initialUrlKind: getCodexReferenceImageUrlKind(attachment.imageUrl),
          finalUrlKind: getCodexReferenceImageUrlKind(imageUrl),
          hasMediaRef: Boolean(mediaRef),
          hasArtifactId: Boolean(artifactId),
          hasReadableFallbackAsset,
        });
      }

      if (nextNodes !== currentNodes) {
        nodesRef.current = nextNodes;
        setNodes(nextNodes);
      }

      return preparedAttachments;
    },
    [nodesRef, setNodes]
  );

  const onNodeClick = useCallback<NodeMouseHandler<WorkflowCanvasNode>>((event, node) => {
    setSelectedGroupId(null);
    if (node.data.kind !== "image") return;
    if (!event.ctrlKey && !event.metaKey) return;

    setAssistantOpen(true);
    setAgentImageReferencePanelActive((active) => active || !assistantOpen);
    setAgentImageReferenceNodeIds((current) => {
      return current.includes(node.id) ? current : [...current, node.id];
    });
    setAgentImageReferencesPinned(false);
  }, [assistantOpen, setSelectedGroupId]);

  const toggleAssistantOpen = useCallback(() => {
    setAgentImageReferencePanelActive(false);
    setAssistantOpen((open) => !open);
  }, []);

  const pinAgentImageReferences = useCallback(() => {
    setAgentImageReferencesPinned(true);
    setAgentImageReferencePanelActive(false);
  }, []);

  const clearAgentImageReferences = useCallback(() => {
    setAgentImageReferenceNodeIds([]);
    setAgentImageReferencesPinned(false);
    setAgentImageReferencePanelActive(false);
  }, []);

  const clearAgentImageReferencePanel = useCallback(() => {
    setAgentImageReferenceNodeIds([]);
    setAgentImageReferencesPinned(false);
    setAgentImageReferencePanelActive(false);
    if (agentImageReferencePanelActive) setAssistantOpen(false);
  }, [agentImageReferencePanelActive]);

  const removeAgentImageReference = useCallback((nodeId: string) => {
    setAgentImageReferenceNodeIds((current) => current.filter((item) => item !== nodeId));
    setAgentImageReferencesPinned(false);
    setAgentImageReferencePanelActive(false);
  }, []);

  const addAgentImageReferenceFromAttachment = useCallback(
    (attachment: AgentMessageAttachment) => {
      const targetNode = findAgentImageAttachmentReferenceNode(attachment, nodesRef.current);
      if (!targetNode) return;

      setAssistantOpen(true);
      setAgentImageReferencesPinned(true);
      setAgentImageReferencePanelActive(false);
      setAgentImageReferenceNodeIds((current) => {
        return current.includes(targetNode.id) ? current : [...current, targetNode.id];
      });
    },
    [nodesRef]
  );

  const resolveAgentImageAttachmentUrl = useCallback(
    (attachment: AgentMessageAttachment) => {
      const targetNode = findAgentImageAttachmentReferenceNode(attachment, nodesRef.current);
      return targetNode ? resolveAgentUsableImage(targetNode)?.imageUrl : undefined;
    },
    [nodesRef]
  );

  return {
    assistantOpen,
    agentImageReferences,
    selectedAgentImageReferences,
    agentContextSelectedNodeIds,
    agentContextFocusedNodeId,
    agentImageReferencesPinned,
    prepareAgentImageReferenceAttachments,
    onNodeClick,
    toggleAssistantOpen,
    pinAgentImageReferences,
    clearAgentImageReferences,
    clearAgentImageReferencePanel,
    removeAgentImageReference,
    addAgentImageReferenceFromAttachment,
    resolveAgentImageAttachmentUrl,
  };
}
