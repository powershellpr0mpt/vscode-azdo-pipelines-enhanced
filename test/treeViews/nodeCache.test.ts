import { describe, it, expect } from "vitest";
import { NodeCache } from "../../src/treeViews/nodeCache";
import type { TreeNode } from "../../src/treeViews/nodes";

function makeNode(id: string, label: string, extra?: Partial<TreeNode>): TreeNode {
  return {
    id,
    label,
    contextValue: "pipeline",
    collapsibleState: "collapsed",
    ...extra,
  };
}

describe("NodeCache", () => {
  describe("getOrCreate", () => {
    it("returns the node itself when the ID is not yet cached", () => {
      const cache = new NodeCache();
      const node = makeNode("a", "Alpha");
      const result = cache.getOrCreate(node);
      expect(result).toBe(node);
    });

    it("returns the original object reference on second call with the same ID", () => {
      const cache = new NodeCache();
      const first = cache.getOrCreate(makeNode("a", "Alpha"));
      const second = cache.getOrCreate(makeNode("a", "Alpha Again"));
      expect(second).toBe(first);
    });

    it("updates properties of the cached node in-place on second call", () => {
      const cache = new NodeCache();
      const original = cache.getOrCreate(makeNode("a", "Alpha"));
      cache.getOrCreate(makeNode("a", "Alpha Updated", { description: "new desc" }));

      expect(original.label).toBe("Alpha Updated");
      expect(original.description).toBe("new desc");
    });

    it("handles multiple nodes with distinct IDs independently", () => {
      const cache = new NodeCache();
      const a = cache.getOrCreate(makeNode("a", "A"));
      const b = cache.getOrCreate(makeNode("b", "B"));

      expect(a).not.toBe(b);
      expect(a.label).toBe("A");
      expect(b.label).toBe("B");
    });
  });

  describe("clear", () => {
    it("removes all cached nodes so the next getOrCreate creates fresh entries", () => {
      const cache = new NodeCache();
      const original = cache.getOrCreate(makeNode("a", "Alpha"));
      cache.clear();

      const fresh = makeNode("a", "Fresh Alpha");
      const result = cache.getOrCreate(fresh);

      // After clear, a new node object is stored — not the old one
      expect(result).toBe(fresh);
      expect(result).not.toBe(original);
    });

    it("allows re-populating the cache after clearing", () => {
      const cache = new NodeCache();
      cache.getOrCreate(makeNode("a", "Alpha"));
      cache.getOrCreate(makeNode("b", "Beta"));
      cache.clear();

      const newA = cache.getOrCreate(makeNode("a", "New Alpha"));
      const newB = cache.getOrCreate(makeNode("b", "New Beta"));

      expect(newA.label).toBe("New Alpha");
      expect(newB.label).toBe("New Beta");
    });
  });
});
