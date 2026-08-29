import type { AgentImageGenerationSettings, AgentPatch } from "./agent-types";
import { createWorkflowNode } from "../workflow-data";
import {
  ensureReferenceForEdge,
  removeReferenceForEdge,
  createWorkflowNodeReference,
  upsertWorkflowNodeReference,
} from "../workflow-reference-sync";
import type {
  WorkflowCanvasEdge,
  WorkflowCanvasNode,
  WorkflowImageParams,
  WorkflowTextParams,
} from "../workflow-types";

type ApplyAgentPatchesInput = {
  nodes: WorkflowCanvasNode[];
  edges: WorkflowCanvasEdge[];
  patches: AgentPatch[];
  viewportCenter?: { x: number; y: number };
};

const supportedImageQualities: WorkflowImageParams["quality"][] = ["low", "medium", "high"];
const supportedImageResolutions: WorkflowImageParams["resolution"][] = ["1k", "2k", "4k"];
const supportedImageAspectRatios = new Set(["auto", "1:1", "9:16", "16:9", "3:4", "4:3", "3:2", "2:3", "4:5", "5:4", "21:9", "9:21"]);

export type ApplyAgentPatchesResult = {
  nodes: WorkflowCanvasNode[];
  edges: WorkflowCanvasEdge[];
  notices: string[];
  selectedNodeIds: string[];
  focusedNodeId: string | null;
};

function applyImageGenerationSettings(
  params: WorkflowImageParams,
  settings?: AgentImageGenerationSettings
): WorkflowImageParams {
  if (!settings) return params;

  return {
    ...params,
    ...(typeof settings.model === "string" && settings.model.trim() ? { model: settings.model.trim() } : {}),
    ...(typeof settings.providerId === "string" && settings.providerId.trim() ? { providerId: settings.providerId.trim() } : {}),
    ...(typeof settings.aspectRatio === "string" && supportedImageAspectRatios.has(settings.aspectRatio) ? { aspectRatio: settings.aspectRatio } : {}),
    ...(settings.quality && supportedImageQualities.includes(settings.quality) ? { quality: settings.quality } : {}),
    ...(settings.resolution && supportedImageResolutions.includes(settings.resolution) ? { resolution: settings.resolution } : {}),
    // Agent patches represent one independent canvas output. Batch cardinality
    // is already expanded into separate patches/tool calls by the Brain
    // compiler; never let a legacy multiplier re-expand this node.
    multiplier: "1x",
  } satisfies WorkflowImageParams;
}

function mergeNodePatch(node: WorkflowCanvasNode, dataPatch: { title?: string; eyebrow?: string; prompt?: string; model?: string; mode?: string; status?: WorkflowCanvasNode["data"]["status"] }) {
  const nextParams =
    node.data.kind === "text"
      ? ({
          ...(node.data.params as WorkflowTextParams),
          ...(typeof dataPatch.prompt === "string" ? { prompt: dataPatch.prompt } : {}),
          ...(typeof dataPatch.model === "string" ? { model: dataPatch.model } : {}),
          ...(typeof dataPatch.mode === "string" ? { mode: dataPatch.mode as WorkflowTextParams["mode"] } : {}),
        } satisfies WorkflowTextParams)
      : ({
          ...(node.data.params as WorkflowImageParams),
          ...(typeof dataPatch.prompt === "string" ? { prompt: dataPatch.prompt } : {}),
          ...(typeof dataPatch.model === "string" ? { model: dataPatch.model } : {}),
        } satisfies WorkflowImageParams);

  return {
    ...node,
    data: {
      ...node.data,
      title: dataPatch.title ?? node.data.title,
      eyebrow: dataPatch.eyebrow ?? node.data.eyebrow,
      status: dataPatch.status ?? node.data.status,
      params: nextParams,
    },
  };
}

function createEdgeId(sourceNodeId: string, targetNodeId: string) {
  return `edge-${sourceNodeId}-${targetNodeId}-${Date.now()}`;
}

export function applyAgentPatches(input: ApplyAgentPatchesInput): ApplyAgentPatchesResult {
  let nodes = input.nodes.map((node) => ({ ...node, position: { ...node.position }, data: { ...node.data } }));
  let edges = input.edges.map((edge) => ({ ...edge }));
  const notices: string[] = [];
  let selectedNodeIds: string[] = [];
  let focusedNodeId: string | null = null;

  for (const patch of input.patches) {
    switch (patch.op) {
      case "create_node": {
        const position = patch.position ?? input.viewportCenter ?? { x: 0, y: 0 };
        const baseNode = createWorkflowNode(patch.nodeKind, position, nodes.length);
        const nextNode = mergeNodePatch(
          {
            ...baseNode,
            id: patch.nodeId,
            selected: true,
          },
          {
            title: patch.node.title,
            eyebrow: patch.node.eyebrow,
            prompt: patch.node.prompt,
            model: patch.node.model,
            mode: patch.node.mode,
            status: patch.node.status,
          }
        );
        const nodeWithVisualBrief = patch.node.visualBrief
          ? {
              ...nextNode,
              data: {
                ...nextNode.data,
                visualBrief: patch.node.visualBrief,
              },
            }
          : nextNode;
        const nodeWithImageGenerationSettings =
          nodeWithVisualBrief.data.kind === "image" && patch.node.imageGenerationSettings
            ? {
                ...nodeWithVisualBrief,
                data: {
                  ...nodeWithVisualBrief.data,
                  params: applyImageGenerationSettings(
                    nodeWithVisualBrief.data.params as WorkflowImageParams,
                    patch.node.imageGenerationSettings
                  ),
                },
              }
            : nodeWithVisualBrief;
        nodes = [...nodes.map((node) => ({ ...node, selected: false })), nodeWithImageGenerationSettings];
        selectedNodeIds = [nextNode.id];
        focusedNodeId = nextNode.id;
        break;
      }
      case "update_node_data": {
        let matched = false;
        nodes = nodes.map((node) => {
          if (node.id !== patch.nodeId) return node;
          matched = true;
          return mergeNodePatch(node, patch.dataPatch);
        });
        if (!matched) {
          throw new Error(`Agent patch rejected: node not found (${patch.nodeId})`);
        }
        break;
      }
      case "move_node": {
        let matched = false;
        nodes = nodes.map((node) => {
          if (node.id !== patch.nodeId) return node;
          matched = true;
          return {
            ...node,
            position: { ...patch.position },
          };
        });
        if (!matched) {
          throw new Error(`Agent patch rejected: node not found (${patch.nodeId})`);
        }
        break;
      }
      case "create_edge": {
        const exists = edges.some(
          (edge) =>
            edge.source === patch.sourceNodeId &&
            edge.target === patch.targetNodeId
        );
        if (!exists) {
          const nextEdge = {
            id: patch.edgeId ?? createEdgeId(patch.sourceNodeId, patch.targetNodeId),
            source: patch.sourceNodeId,
            target: patch.targetNodeId,
            sourceHandle: "right",
            targetHandle: "left",
            type: "workflow",
            animated: false,
          } satisfies WorkflowCanvasEdge;
          edges = [
            ...edges,
            nextEdge,
          ];
          nodes = ensureReferenceForEdge(nodes, nextEdge);
        }
        break;
      }
      case "delete_edge": {
        const edgeToDelete = edges.find((edge) => edge.id === patch.edgeId);
        const nextEdges = edges.filter((edge) => edge.id !== patch.edgeId);
        if (nextEdges.length === edges.length) {
          throw new Error(`Agent patch rejected: edge not found (${patch.edgeId})`);
        }
        if (edgeToDelete) {
          nodes = removeReferenceForEdge(nodes, edgeToDelete, nextEdges);
        }
        edges = nextEdges;
        break;
      }
      case "add_node_reference": {
        const sourceNode = nodes.find((node) => node.id === patch.sourceNodeId);
        if (!sourceNode) {
          throw new Error(`Agent patch rejected: source node not found (${patch.sourceNodeId})`);
        }
        const reference = createWorkflowNodeReference(sourceNode);
        let matched = false;
        nodes = nodes.map((node) => {
          if (node.id !== patch.nodeId) return node;
          matched = true;
          return upsertWorkflowNodeReference(node, reference);
        });
        if (!matched) {
          throw new Error(`Agent patch rejected: target node not found (${patch.nodeId})`);
        }
        break;
      }
      case "set_node_status": {
        let matched = false;
        nodes = nodes.map((node) => {
          if (node.id !== patch.nodeId) return node;
          matched = true;
          return {
            ...node,
            data: {
              ...node.data,
              status: patch.status,
            },
          };
        });
        if (!matched) {
          throw new Error(`Agent patch rejected: node not found (${patch.nodeId})`);
        }
        break;
      }
      case "show_notice": {
        notices.push(patch.message);
        break;
      }
      default: {
        const unknownPatch: never = patch;
        throw new Error(`Agent patch rejected: unsupported operation ${(unknownPatch as { op?: string }).op ?? "unknown"}`);
      }
    }
  }

  return {
    nodes,
    edges,
    notices,
    selectedNodeIds,
    focusedNodeId,
  };
}
