import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { PipelineService } from "../../src/services/pipelineService";
import type { AzdoClient } from "../../src/api/azdo-client";
import type {
  AzdoPipelinesResponse,
  AzdoBuildsResponse,
  AzdoTimeline,
} from "../../src/api/types";

function createMockClient(): AzdoClient {
  return {
    get: vi.fn(),
    getText: vi.fn(),
    post: vi.fn(),
    patch: vi.fn(),
    isThrottled: vi.fn().mockReturnValue(false),
  } as unknown as AzdoClient;
}

const baseBuildValue = {
  id: 100,
  buildNumber: "20260324.1",
  status: "completed" as const,
  result: "succeeded" as const,
  sourceBranch: "refs/heads/main",
  sourceVersion: "abc123",
  definition: { id: 1, name: "CI" },
  project: { id: "proj1", name: "myproject" },
  requestedFor: { displayName: "User" },
  startTime: "2026-03-24T10:00:00Z",
  finishTime: "2026-03-24T10:05:00Z",
  queueTime: "2026-03-24T09:59:00Z",
  triggerInfo: {},
  repository: { id: "repo1", name: "myrepo", type: "TfsGit" },
  _links: { web: { href: "https://dev.azure.com/myorg/myproject/_build/results?buildId=100" } },
};

describe("PipelineService", () => {
  let service: PipelineService;
  let mockClient: AzdoClient;

  beforeEach(() => {
    mockClient = createMockClient();
    service = new PipelineService(mockClient, "myproject");
  });

  afterEach(() => {
    service.dispose();
  });

  // ── getPipelines() ─────────────────────────────────────────────────────────

  it("fetches pipelines", async () => {
    const response: AzdoPipelinesResponse = {
      count: 1,
      value: [{ id: 1, name: "CI", folder: "\\", revision: 1 }],
    };
    vi.mocked(mockClient.get).mockResolvedValue(response);

    const pipelines = await service.getPipelines();
    expect(pipelines).toHaveLength(1);
    expect(pipelines[0].name).toBe("CI");
  });

  // ── getBuilds() ────────────────────────────────────────────────────────────

  it("fetches builds for a pipeline", async () => {
    const response: AzdoBuildsResponse = {
      count: 1,
      value: [baseBuildValue],
    };
    vi.mocked(mockClient.get).mockResolvedValue(response);

    const builds = await service.getBuilds(1);
    expect(builds).toHaveLength(1);
    expect(builds[0].buildNumber).toBe("20260324.1");
  });

  it("includes branchName in API call when provided", async () => {
    const response: AzdoBuildsResponse = { count: 0, value: [] };
    vi.mocked(mockClient.get).mockResolvedValue(response);

    await service.getBuilds(1, "refs/heads/feature");

    expect(mockClient.get).toHaveBeenCalledWith(
      expect.stringContaining("branchName=refs%2Fheads%2Ffeature")
    );
  });

  // ── 304 / caching ─────────────────────────────────────────────────────────

  it("returns cached data when API returns undefined (304)", async () => {
    const response: AzdoPipelinesResponse = {
      count: 1,
      value: [{ id: 1, name: "CI", folder: "\\", revision: 1 }],
    };
    vi.mocked(mockClient.get).mockResolvedValueOnce(response);
    const first = await service.getPipelines();

    vi.mocked(mockClient.get).mockResolvedValueOnce(undefined);
    const second = await service.getPipelines();

    expect(second).toEqual(first);
  });

  // ── getTimeline() ──────────────────────────────────────────────────────────

  it("fetches timeline for a build", async () => {
    const timeline: AzdoTimeline = {
      records: [
        {
          id: "s1", parentId: undefined, type: "Stage", name: "Build",
          state: "completed", result: "succeeded",
          startTime: "2026-01-01T00:00:00Z", finishTime: "2026-01-01T00:01:00Z",
          order: 1, log: undefined, identifier: "Build",
        },
      ],
      id: "tl1", changeId: 1, lastChangedBy: "system", lastChangedOn: "2026-01-01T00:01:00Z",
    };
    vi.mocked(mockClient.get).mockResolvedValue(timeline);

    const result = await service.getTimeline(100);
    expect(result).toHaveLength(1);
    expect(result[0].record.name).toBe("Build");
  });

  it("returns the same tree reference when timeline changeId is unchanged", async () => {
    const timeline: AzdoTimeline = {
      records: [
        {
          id: "s1", parentId: undefined, type: "Stage", name: "Build",
          state: "completed", result: "succeeded",
          startTime: "2026-01-01T00:00:00Z", finishTime: "2026-01-01T00:01:00Z",
          order: 1, log: undefined, identifier: "Build",
        },
      ],
      id: "tl1", changeId: 42, lastChangedBy: "system", lastChangedOn: "2026-01-01T00:01:00Z",
    };
    vi.mocked(mockClient.get).mockResolvedValue(timeline);

    const first = await service.getTimeline(100);

    const listener = vi.fn();
    service.onDidChange(listener);

    const second = await service.getTimeline(100);

    // Same object reference — returned from cache
    expect(second).toBe(first);
    // No change event emitted when data hasn't changed
    expect(listener).not.toHaveBeenCalled();
  });

  // ── onDidChange event ─────────────────────────────────────────────────────

  it("emits change event when data changes", async () => {
    const listener = vi.fn();
    service.onDidChange(listener);

    const response: AzdoPipelinesResponse = {
      count: 1,
      value: [{ id: 1, name: "CI", folder: "\\", revision: 1 }],
    };
    vi.mocked(mockClient.get).mockResolvedValue(response);
    await service.getPipelines();

    expect(listener).toHaveBeenCalled();
  });

  // ── getLogContent() ───────────────────────────────────────────────────────

  describe("getLogContent", () => {
    it("calls getText with the correct build and log path", async () => {
      vi.mocked(mockClient.getText).mockResolvedValue("##[group]Step\nsome output\n##[endgroup]");

      const content = await service.getLogContent(100, 5);

      expect(content).toBe("##[group]Step\nsome output\n##[endgroup]");
      expect(mockClient.getText).toHaveBeenCalledWith(
        expect.stringContaining("builds/100/logs/5")
      );
    });

    it("returns undefined when getText returns undefined", async () => {
      vi.mocked(mockClient.getText).mockResolvedValue(undefined);
      const content = await service.getLogContent(100, 5);
      expect(content).toBeUndefined();
    });
  });

  // ── triggerRun() ──────────────────────────────────────────────────────────

  describe("triggerRun", () => {
    it("posts to the correct pipeline runs endpoint with a branch ref", async () => {
      vi.mocked(mockClient.post).mockResolvedValue(baseBuildValue);
      const listener = vi.fn();
      service.onDidChange(listener);

      const result = await service.triggerRun(1, "main");

      expect(mockClient.post).toHaveBeenCalledWith(
        expect.stringContaining("_apis/pipelines/1/runs"),
        expect.objectContaining({
          resources: { repositories: { self: { refName: "refs/heads/main" } } },
        })
      );
      expect(result).toBe(baseBuildValue);
      expect(listener).toHaveBeenCalled();
    });

    it("posts an empty body when no branch is specified", async () => {
      vi.mocked(mockClient.post).mockResolvedValue(baseBuildValue);

      await service.triggerRun(1);

      expect(mockClient.post).toHaveBeenCalledWith(
        expect.stringContaining("_apis/pipelines/1/runs"),
        {}
      );
    });
  });

  // ── cancelRun() ───────────────────────────────────────────────────────────

  describe("cancelRun", () => {
    it("patches the build with status cancelling and emits change", async () => {
      vi.mocked(mockClient.patch).mockResolvedValue({});
      const listener = vi.fn();
      service.onDidChange(listener);

      await service.cancelRun(100);

      expect(mockClient.patch).toHaveBeenCalledWith(
        expect.stringContaining("builds/100"),
        { status: "cancelling" }
      );
      expect(listener).toHaveBeenCalled();
    });
  });

  // ── retryRun() ────────────────────────────────────────────────────────────

  describe("retryRun", () => {
    it("patches with retry=true in the URL and emits change", async () => {
      vi.mocked(mockClient.patch).mockResolvedValue({});
      const listener = vi.fn();
      service.onDidChange(listener);

      await service.retryRun(100);

      expect(mockClient.patch).toHaveBeenCalledWith(
        expect.stringContaining("retry=true"),
        {}
      );
      expect(listener).toHaveBeenCalled();
    });
  });

  // ── timeline cache eviction (WHX-003) ──────────────────────────────────

  describe("timeline cache eviction", () => {
    it("evicts oldest timeline entry when cache exceeds max size", async () => {
      // PipelineService.TIMELINE_CACHE_MAX is 50; push 51 unique buildIds
      for (let i = 0; i <= 50; i++) {
        const timeline: AzdoTimeline = {
          records: [
            {
              id: `s-${i}`, parentId: undefined, type: "Stage", name: `Build-${i}`,
              state: "completed", result: "succeeded",
              startTime: "2026-01-01T00:00:00Z", finishTime: "2026-01-01T00:01:00Z",
              order: 1, log: undefined, identifier: `Build-${i}`,
            },
          ],
          id: `tl-${i}`, changeId: i, lastChangedBy: "system", lastChangedOn: "2026-01-01T00:01:00Z",
        };
        vi.mocked(mockClient.get).mockResolvedValueOnce(timeline);
        await service.getTimeline(i);
      }

      // Request buildId 0 again with same changeId — if evicted, the service
      // will rebuild the tree and emit a change event
      const listener = vi.fn();
      service.onDidChange(listener);

      const freshTimeline: AzdoTimeline = {
        records: [
          {
            id: "s-0", parentId: undefined, type: "Stage", name: "Build-0-fresh",
            state: "completed", result: "succeeded",
            startTime: "2026-01-01T00:00:00Z", finishTime: "2026-01-01T00:01:00Z",
            order: 1, log: undefined, identifier: "Build-0",
          },
        ],
        id: "tl-0", changeId: 0, lastChangedBy: "system", lastChangedOn: "2026-01-01T00:01:00Z",
      };
      vi.mocked(mockClient.get).mockResolvedValueOnce(freshTimeline);
      const result = await service.getTimeline(0);

      // Should have rebuilt (change event emitted) because the old entry was evicted
      expect(result[0].record.name).toBe("Build-0-fresh");
      expect(listener).toHaveBeenCalled();
    });
  });
});
