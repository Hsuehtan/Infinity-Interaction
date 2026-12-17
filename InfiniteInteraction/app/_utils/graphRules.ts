import { addEdge, Connection, Edge } from '@xyflow/react';

import type { AppEdge, AppNode } from '../_types';
import { isValidNodeOutputHandle } from './nodeOutputs';

const normalizeHandle = (handle: string | null | undefined) => handle ?? null;

export const hasNode = (nodes: AppNode[], id: string | null | undefined) => {
  return Boolean(id && nodes.some((node) => node.id === id));
};

export const hasSourceHandleEdge = (
  edges: Edge[],
  source: string | null | undefined,
  sourceHandle: string | null | undefined
) => {
  return edges.some((edge) => edge.source === source && normalizeHandle(edge.sourceHandle) === normalizeHandle(sourceHandle));
};

export const isValidGraphConnection = (connection: Connection | Edge, edges: Edge[], nodes?: AppNode[]) => {
  if (!connection.source || !connection.target) return false;
  // Re-entering a scene is meaningful only for a real, enabled story output.
  if (connection.source === connection.target &&
      !isValidNodeOutputHandle(nodes?.find(node=>node.id===connection.source),connection.sourceHandle)) return false;
  if (nodes && (!hasNode(nodes, connection.source) || !hasNode(nodes, connection.target))) return false;
  return !hasSourceHandleEdge(edges, connection.source, connection.sourceHandle);
};

export const addGraphEdge = (connection: Connection, edges: AppEdge[], nodes?: AppNode[]) => {
  if (!isValidGraphConnection(connection, edges, nodes)) return edges;
  return addEdge(connection, edges) as AppEdge[];
};

export const filterEdgesForNodes = (edges: AppEdge[] | undefined, nodes: AppNode[]) => {
  if (!Array.isArray(edges)) return [];
  const byId = new Map(nodes.map(node=>[node.id,node]));
  return edges.filter(edge=>byId.has(edge.source) && byId.has(edge.target) &&
    (edge.source!==edge.target || isValidNodeOutputHandle(byId.get(edge.source),edge.sourceHandle)));
};
