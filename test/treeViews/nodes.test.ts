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

  it("uses warning icon for completed/partiallySucceeded", () => {
    const node = createRunNode({ ...baseBuild, result: "partiallySucceeded" });
    expect(node.iconId).toBe("warning");
  });

  it("uses circle-slash icon for completed/canceled", () => {
    const node = createRunNode({ ...baseBuild, result: "canceled" });
    expect(node.iconId).toBe("circle-slash");
  });

  it("uses question icon for completed with unknown result", () => {
    const node = createRunNode({ ...baseBuild, result: "none" });
    expect(node.iconId).toBe("question");
  });

  it("uses loading icon for inProgress", () => {
    const node = createRunNode({ ...baseBuild, status: "inProgress", result: undefined });
    expect(node.iconId).toBe("loading~spin");
  });

  it("uses loading icon for cancelling", () => {
    const node = createRunNode({ ...baseBuild, status: "cancelling", result: undefined });
    expect(node.iconId).toBe("loading~spin");
  });

  it("uses clock icon for notStarted", () => {
    const node = createRunNode({ ...baseBuild, status: "notStarted", result: undefined });
    expect(node.iconId).toBe("watch");
  });

  it("uses clock icon for postponed", () => {
    const node = createRunNode({ ...baseBuild, status: "postponed", result: undefined });
    expect(node.iconId).toBe("watch");
  });

  it("strips refs/heads/ prefix from branch in description", () => {
    const node = createRunNode(baseBuild);
    expect(node.description).toContain("main");
    expect(node.description).not.toContain("refs/heads/");
  });

  it("includes commit message in description when triggerInfo has ci.message", () => {
    const node = createRunNode(baseBuild);
    expect(node.description).toContain("Fix the bug");
  });

  it("omits commit message from description when triggerInfo has no ci.message", () => {
    const node = createRunNode({ ...baseBuild, triggerInfo: {} });
    expect(node.description).not.toContain("Fix the bug");
    expect(node.description).toContain("main");
  });

  it("is expanded for inProgress runs and collapsed for completed ones", () => {
    const inProgress = createRunNode({ ...baseBuild, status: "inProgress", result: undefined });
    const completed = createRunNode(baseBuild);
    expect(inProgress.collapsibleState).toBe("expanded");
    expect(completed.collapsibleState).toBe("collapsed");
  });
});

describe("createTimelineNode", () => {
  function makeTimelineNode(
    type: string,
    overrides: Partial<TimelineNode["record"]> = {},
    children: TimelineNode[] = []
  ): TimelineNode {
    return {
      record: {
        id: "n1", parentId: undefined, type, name: "MyNode",
        state: "completed", result: "succeeded",
        startTime: "2026-01-01T00:00:00Z", finishTime: "2026-01-01T00:01:00Z",
        order: 1, log: undefined, identifier: "MyNode",
        ...overrides,
      },
      children,
    };
  }

  it("creates a stage node", () => {
    const node = createTimelineNode(makeTimelineNode("Stage"), 100, "myorg", "myproject");
    expect(node.label).toBe("MyNode");
    expect(node.contextValue).toBe("stage");
  });

  it("creates a job node for Job type", () => {
    const node = createTimelineNode(makeTimelineNode("Job"), 100, "myorg", "myproject");
    expect(node.contextValue).toBe("job");
  });

  it("creates a job node for Phase type", () => {
    const node = createTimelineNode(makeTimelineNode("Phase"), 100, "myorg", "myproject");
    expect(node.contextValue).toBe("job");
  });

  it("uses 'timeline' contextValue for unknown types", () => {
    const node = createTimelineNode(makeTimelineNode("Unknown"), 100, "myorg", "myproject");
    expect(node.contextValue).toBe("timeline");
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

  it("has no command for a task without a log", () => {
    const node = createTimelineNode(makeTimelineNode("Task", { log: undefined }), 100);
    expect(node.command).toBeUndefined();
  });

  it("is collapsible when the node has children", () => {
    const child = makeTimelineNode("Task");
    const parent = makeTimelineNode("Job", {}, [child]);
    const node = createTimelineNode(parent, 100);
    expect(node.collapsibleState).toBe("collapsed");
  });

  it("is not collapsible when the node has no children", () => {
    const node = createTimelineNode(makeTimelineNode("Task"), 100);
    expect(node.collapsibleState).toBe("none");
  });

  it("shows duration in description for completed nodes", () => {
    // 90 seconds → "1m 30s"
    const node = createTimelineNode(
      makeTimelineNode("Stage", {
        startTime: "2026-01-01T00:00:00Z",
        finishTime: "2026-01-01T00:01:30Z",
      }),
      100
    );
    expect(node.description).toBe("1m 30s");
  });

  it("shows no description when timing info is missing", () => {
    const node = createTimelineNode(
      makeTimelineNode("Stage", { startTime: undefined, finishTime: undefined }),
      100
    );
    expect(node.description).toBeUndefined();
  });

  // Icon states
  it("uses loading icon for inProgress state", () => {
    const node = createTimelineNode(
      makeTimelineNode("Job", { state: "inProgress", result: undefined }),
      100
    );
    expect(node.iconId).toBe("loading~spin");
  });

  it("uses watch icon for pending state", () => {
    const node = createTimelineNode(
      makeTimelineNode("Job", { state: "pending", result: undefined }),
      100
    );
    expect(node.iconId).toBe("watch");
  });

  it("uses pass icon for completed/succeeded", () => {
    const node = createTimelineNode(makeTimelineNode("Job"), 100);
    expect(node.iconId).toBe("pass");
  });

  it("uses error icon for completed/failed", () => {
    const node = createTimelineNode(
      makeTimelineNode("Job", { result: "failed" }),
      100
    );
    expect(node.iconId).toBe("error");
  });

  it("uses warning icon for completed/succeededWithIssues", () => {
    const node = createTimelineNode(
      makeTimelineNode("Job", { result: "succeededWithIssues" }),
      100
    );
    expect(node.iconId).toBe("warning");
  });

  it("uses circle-slash icon for completed/canceled", () => {
    const node = createTimelineNode(
      makeTimelineNode("Job", { result: "canceled" }),
      100
    );
    expect(node.iconId).toBe("circle-slash");
  });

  it("uses circle-slash icon for completed/abandoned", () => {
    const node = createTimelineNode(
      makeTimelineNode("Job", { result: "abandoned" }),
      100
    );
    expect(node.iconId).toBe("circle-slash");
  });

  it("uses step-over icon for completed/skipped", () => {
    const node = createTimelineNode(
      makeTimelineNode("Job", { result: "skipped" }),
      100
    );
    expect(node.iconId).toBe("debug-step-over");
  });
});
