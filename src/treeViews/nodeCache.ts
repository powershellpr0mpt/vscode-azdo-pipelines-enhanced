import type { TreeNode } from "./nodes";

export class NodeCache {
  private cache = new Map<string, TreeNode>();

  getOrCreate(node: TreeNode): TreeNode {
    const existing = this.cache.get(node.id);
    if (existing) {
      Object.assign(existing, node);
      return existing;
    }
    this.cache.set(node.id, node);
    return node;
  }

  clear(): void {
    this.cache.clear();
  }
}
