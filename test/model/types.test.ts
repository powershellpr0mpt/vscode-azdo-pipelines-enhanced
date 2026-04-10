import { describe, it, expect } from "vitest";
import { buildTimelineTree, type TimelineNode } from "../../src/model/types";
import type { AzdoTimelineRecord } from "../../src/api/types";

function makeRecord(overrides: Partial<AzdoTimelineRecord> & { id: string; type: string; name: string }): AzdoTimelineRecord {
  return {
    parentId: undefined,
    state: "completed",
    result: "succeeded",
    startTime: "2026-01-01T00:00:00Z",
    finishTime: "2026-01-01T00:01:00Z",
    order: 0,
    log: undefined,
    identifier: undefined,
    ...overrides,
  };
}

describe("buildTimelineTree", () => {
  it("builds a stage > job > task hierarchy", () => {
    const records: AzdoTimelineRecord[] = [
      makeRecord({ id: "s1", type: "Stage", name: "Build", order: 1 }),
      makeRecord({ id: "j1", type: "Job", name: "BuildJob", parentId: "s1", order: 1 }),
      makeRecord({ id: "t1", type: "Task", name: "Restore", parentId: "j1", order: 1, log: { id: 10, url: "" } }),
      makeRecord({ id: "t2", type: "Task", name: "Compile", parentId: "j1", order: 2, log: { id: 11, url: "" } }),
    ];

    const tree = buildTimelineTree(records);

    expect(tree).toHaveLength(1);
    expect(tree[0].record.name).toBe("Build");
    expect(tree[0].children).toHaveLength(1);
    expect(tree[0].children[0].record.name).toBe("BuildJob");
    expect(tree[0].children[0].children).toHaveLength(2);
    expect(tree[0].children[0].children[0].record.name).toBe("Restore");
    expect(tree[0].children[0].children[1].record.name).toBe("Compile");
  });

  it("sorts children by order", () => {
    const records: AzdoTimelineRecord[] = [
      makeRecord({ id: "s1", type: "Stage", name: "Build", order: 1 }),
      makeRecord({ id: "j1", type: "Job", name: "Second", parentId: "s1", order: 2 }),
      makeRecord({ id: "j2", type: "Job", name: "First", parentId: "s1", order: 1 }),
    ];

    const tree = buildTimelineTree(records);
    expect(tree[0].children[0].record.name).toBe("First");
    expect(tree[0].children[1].record.name).toBe("Second");
  });

  it("filters out Checkpoint types", () => {
    const records: AzdoTimelineRecord[] = [
      makeRecord({ id: "s1", type: "Stage", name: "Deploy", order: 1 }),
      makeRecord({ id: "cp1", type: "Checkpoint", name: "Approval", parentId: "s1", order: 0 }),
      makeRecord({ id: "j1", type: "Job", name: "DeployJob", parentId: "s1", order: 1 }),
    ];

    const tree = buildTimelineTree(records);
    expect(tree[0].children).toHaveLength(1);
    expect(tree[0].children[0].record.name).toBe("DeployJob");
  });

  it("filters out CheckpointApproval types", () => {
    const records: AzdoTimelineRecord[] = [
      makeRecord({ id: "s1", type: "Stage", name: "Deploy", order: 1 }),
      makeRecord({ id: "cp1", type: "CheckpointApproval", name: "Approval", parentId: "s1", order: 0 }),
      makeRecord({ id: "j1", type: "Job", name: "DeployJob", parentId: "s1", order: 1 }),
    ];

    const tree = buildTimelineTree(records);
    expect(tree[0].children).toHaveLength(1);
    expect(tree[0].children[0].record.name).toBe("DeployJob");
  });

  it("filters out Checkpoint.TaskCheck and other Checkpoint.* subtypes", () => {
    const records: AzdoTimelineRecord[] = [
      makeRecord({ id: "s1", type: "Stage", name: "Deploy", order: 1 }),
      makeRecord({ id: "cp1", type: "Checkpoint.TaskCheck", name: "TaskCheck1", parentId: "s1", order: 0 }),
      makeRecord({ id: "cp2", type: "Checkpoint.Approval", name: "Approval1", parentId: "s1", order: 0 }),
      makeRecord({ id: "j1", type: "Job", name: "DeployJob", parentId: "s1", order: 1 }),
    ];

    const tree = buildTimelineTree(records);
    expect(tree[0].children).toHaveLength(1);
    expect(tree[0].children[0].record.name).toBe("DeployJob");
  });

  it("handles single-stage pipelines (implicit stage)", () => {
    const records: AzdoTimelineRecord[] = [
      makeRecord({ id: "s1", type: "Stage", name: "__default", order: 1 }),
      makeRecord({ id: "j1", type: "Job", name: "Job", parentId: "s1", order: 1 }),
      makeRecord({ id: "t1", type: "Task", name: "Step1", parentId: "j1", order: 1 }),
    ];

    const tree = buildTimelineTree(records);
    expect(tree).toHaveLength(1);
    expect(tree[0].record.name).toBe("__default");
  });
});
