import { describe, it, expect } from "vitest";
import {
  createPipelineNode,
  createRunNode,
  createTimelineNode,
  type TreeNode,
} from "../../src/treeViews/nodes";
import type { AzdoPipelineRef, AzdoBuild } from "../../src/api/types";
import type { TimelineNode } from "../../src/model/types";

describe("createPipelineNode", () => {
  it("creates a pipeline node with correct label and context", () => {
    const pipeline: AzdoPipelineRef = { id: 1, name: "CI Pipeline", folder: "\\", revision: 1 };
    const node = createPipelineNode(pipeline, "myorg", "myproject");

    expect(node.label).toBe("CI Pipeline");
    expect(node.contextValue).toBe("pipeline");
    expect(node.collapsibleState).toBe("collapsed");
  });
});

describe("createRunNode", () => {
  const baseBuild: AzdoBuild = {
    id: 100,
    buildNumber: "20260324.1",
    status: "completed",
    result: "succeeded",
    sourceBranch: "refs/heads/main",
    sourceVersion: "abc123",
    definition: { id: 1, name: "CI" },
    project: { id: "proj1", name: "myproject" },
    requestedFor: { displayName: "User" },
    startTime: "2026-03-24T10:00:00Z",
    finishTime: "2026-03-24T10:05:00Z",
    queueTime: "2026-03-24T09:59:00Z",
    triggerInfo: { "ci.sourceBranch": "refs/heads/main", "ci.message": "Fix the bug" },
    repository: { id: "repo1", name: "myrepo", type: "TfsGit" },
    _links: { web: { href: "https://dev.azure.com/myorg/myproject/_build/results?buildId=100" } },
  };

  it("creates a run node with build number and branch", () => {
    const node = createRunNode(baseBuild);
    expect(node.label).toContain("#20260324.1");
    expect(node.contextValue).toBe("run");
  });

  it("uses succeeded icon for completed/succeeded", () => {
    const node = createRunNode(baseBuild);
    expect(node.iconId).toBe("pass");
  });

  it("uses error icon for completed/failed", () => {
    const node = createRunNode({ ...baseBuild, result: "failed" });
    expect(node.iconId).toBe("error");
  });

  it("uses loading icon for inProgress", () => {
    const node = createRunNode({ ...baseBuild, status: "inProgress", result: undefined });
    expect(node.iconId).toBe("loading~spin");
  });

  it("uses clock icon for notStarted", () => {
    const node = createRunNode({ ...baseBuild, status: "notStarted", result: undefined });
    expect(node.iconId).toBe("watch");
  });
});

describe("createTimelineNode", () => {
  it("creates a stage node", () => {
    const timelineNode: TimelineNode = {
      record: {
        id: "s1", parentId: undefined, type: "Stage", name: "Build",
        state: "completed", result: "succeeded",
        startTime: "2026-01-01T00:00:00Z", finishTime: "2026-01-01T00:01:00Z",
        order: 1, log: undefined, identifier: "Build",
      },
      children: [],
    };
    const node = createTimelineNode(timelineNode, 100, "myorg", "myproject");
    expect(node.label).toBe("Build");
    expect(node.contextValue).toBe("stage");
  });

  it("creates a task node with log command", () => {
    const timelineNode: TimelineNode = {
      record: {
        id: "t1", parentId: "j1", type: "Task", name: "Run Tests",
        state: "completed", result: "succeeded",
        startTime: "2026-01-01T00:00:00Z", finishTime: "2026-01-01T00:01:00Z",
        order: 1, log: { id: 10, url: "" }, identifier: "RunTests",
      },
      children: [],
    };
    const node = createTimelineNode(timelineNode, 100, "myorg", "myproject");
    expect(node.contextValue).toBe("task");
    expect(node.command).toBeDefined();
    expect(node.command!.command).toBe("azdo-pipelines.open-log");
    expect(node.command!.arguments).toEqual(["myorg", "myproject", 100, 10]);
  });
});
