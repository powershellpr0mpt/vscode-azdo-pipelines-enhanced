import type { AzdoTimelineRecord } from "../api/types";

export interface TimelineNode {
  record: AzdoTimelineRecord;
  children: TimelineNode[];
}

const FILTERED_TYPES = new Set(["Checkpoint", "CheckpointApproval"]);

export function buildTimelineTree(records: AzdoTimelineRecord[]): TimelineNode[] {
  const filtered = records.filter((r) => !FILTERED_TYPES.has(r.type));
  const nodeMap = new Map<string, TimelineNode>();

  for (const record of filtered) {
    nodeMap.set(record.id, { record, children: [] });
  }

  const roots: TimelineNode[] = [];

  for (const record of filtered) {
    const node = nodeMap.get(record.id)!;
    if (record.parentId && nodeMap.has(record.parentId)) {
      nodeMap.get(record.parentId)!.children.push(node);
    } else {
      roots.push(node);
    }
  }

  const sortChildren = (nodes: TimelineNode[]): void => {
    nodes.sort((a, b) => a.record.order - b.record.order);
    for (const node of nodes) {
      sortChildren(node.children);
    }
  };

  sortChildren(roots);
  return roots;
}
