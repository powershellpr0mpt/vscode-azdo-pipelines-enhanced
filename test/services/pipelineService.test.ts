import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { PipelineService } from "../../src/services/pipelineService";
import type { AzdoClient } from "../../src/api/azdo-client";
import type { AzdoPipelinesResponse, AzdoBuildsResponse, AzdoTimeline } from "../../src/api/types";

function createMockClient(): AzdoClient {
  return {
    get: vi.fn(),
    getText: vi.fn(),
  } as unknown as AzdoClient;
}

describe("PipelineService", () => {
  let service: PipelineService;
  let mockClient: AzdoClient;

  beforeEach(() => {
    mockClient = createMockClient();
    service = new PipelineService(mockClient, "myproject", "myrepo");
  });

  afterEach(() => {
    service.dispose();
  });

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

  it("fetches builds for a pipeline", async () => {
    const response: AzdoBuildsResponse = {
      count: 1,
      value: [{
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
        triggerInfo: {},
        repository: { id: "repo1", name: "myrepo", type: "TfsGit" },
        _links: { web: { href: "https://dev.azure.com/myorg/myproject/_build/results?buildId=100" } },
      }],
    };
    vi.mocked(mockClient.get).mockResolvedValue(response);

    const builds = await service.getBuilds(1);
    expect(builds).toHaveLength(1);
    expect(builds[0].buildNumber).toBe("20260324.1");
  });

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
});
