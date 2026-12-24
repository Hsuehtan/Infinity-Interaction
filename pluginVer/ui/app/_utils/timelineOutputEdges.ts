import type { Connection } from '@xyflow/react';
import type { AppEdge, AppNode } from '../_types';
import { addGraphEdge } from './graphRules';
import { isValidNodeOutputHandle } from './nodeOutputs';

export * from './nodeOutputs';

export const pruneEdgesForNodeOutputs = (nodes: AppNode[], edges: AppEdge[]) => {
  const nodesById = new Map(nodes.map((node) => [node.id, node]));
  return edges.filter((edge) => {
    if (!nodesById.has(edge.target)) return false;
    const sourceNode = nodesById.get(edge.source);
    return isValidNodeOutputHandle(sourceNode, edge.sourceHandle);
  });
};

export const resolveOutputTargetNodeId = (node: AppNode | null | undefined, edges: AppEdge[], outputId: string) => {
  if (!node) return null;
  return edges.find((edge) => edge.source === node.id && edge.sourceHandle === outputId)?.target ?? null;
};

export const removeTimelineOutputEdge = (edges: AppEdge[], source: string, sourceHandle: string) => (
  edges.filter((edge) => !(edge.source === source && (edge.sourceHandle ?? null) === sourceHandle))
);

export const upsertTimelineOutputEdge = (connection: Connection, edges: AppEdge[], nodes: AppNode[]) => {
  if (!connection.source || !connection.sourceHandle || !connection.target) return edges;
  if (!isValidNodeOutputHandle(nodes.find((node) => node.id === connection.source), connection.sourceHandle)) return edges;
  const withoutExisting = removeTimelineOutputEdge(edges, connection.source, connection.sourceHandle);
  return addGraphEdge(connection, withoutExisting, nodes);
};

export const syncTimelineOutputEdges = pruneEdgesForNodeOutputs;
