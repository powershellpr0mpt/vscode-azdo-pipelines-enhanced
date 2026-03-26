import { EventEmitter } from "events";
import type { AzdoClient } from "../api/azdo-client";
import type {
  AzdoPipelineRef,
  AzdoPipelinesResponse,
  AzdoBuild,
  AzdoBuildsResponse,
  AzdoTimeline,
  AzdoGitRepository,
} from "../api/types";
import { buildTimelineTree, type TimelineNode } from "../model/types";

export class PipelineService {
  private readonly emitter = new EventEmitter();
  private pipelinesCache: AzdoPipelineRef[] | undefined;
  private buildsCache = new Map<string, AzdoBuild[]>();
  private timelineCache = new Map<number, { changeId: number; tree: TimelineNode[] }>();
  private pollingTimers: ReturnType<typeof setInterval>[] = [];
  private resolvedRepoId: string | undefined;

  constructor(
    private readonly client: AzdoClient,
    private readonly project: string,
    private readonly repoName: string
  ) {
    this.emitter.setMaxListeners(50);
  }

  async resolveRepositoryId(): Promise<string | undefined> {
    if (this.resolvedRepoId) {
      return this.resolvedRepoId;
    }
    try {
      const proj = encodeURIComponent(this.project);
      const repo = encodeURIComponent(this.repoName);
      const result = await this.client.get<AzdoGitRepository>(
        `${proj}/_apis/git/repositories/${repo}?api-version=7.1`
      );
      if (result) {
        this.resolvedRepoId = result.id;
        console.log(`[AzDO] Resolved repo "${this.repoName}" → ${result.id}`);
      }
    } catch (e) {
      console.warn(`[AzDO] Could not resolve repo ID for "${this.repoName}", builds will not be filtered by repo`, e);
    }
    return this.resolvedRepoId;
  }

  async getPipelines(): Promise<AzdoPipelineRef[]> {
    const proj = encodeURIComponent(this.project);
    const response = await this.client.get<AzdoPipelinesResponse>(
      `${proj}/_apis/pipelines?api-version=7.1`
    );

    if (response === undefined) {
      return this.pipelinesCache ?? [];
    }

    const changed = JSON.stringify(this.pipelinesCache) !== JSON.stringify(response.value);
    this.pipelinesCache = response.value;
    if (changed) {
      this.emitter.emit("change");
    }
    return response.value;
  }

  async getBuilds(definitionId?: number, branchName?: string, top: number = 20): Promise<AzdoBuild[]> {
    const proj = encodeURIComponent(this.project);
    let path = `${proj}/_apis/build/builds?api-version=7.1&$top=${top}`;
    if (this.resolvedRepoId) {
      path += `&repositoryId=${encodeURIComponent(this.resolvedRepoId)}&repositoryType=TfsGit`;
    }
    if (definitionId !== undefined) {
      path += `&definitions=${definitionId}`;
    }
    if (branchName) {
      path += `&branchName=${encodeURIComponent(branchName)}`;
    }

    const cacheKey = `${definitionId ?? 0}:${branchName ?? ""}`;
    const response = await this.client.get<AzdoBuildsResponse>(path);

    if (response === undefined) {
      return this.buildsCache.get(cacheKey) ?? [];
    }

    const changed = JSON.stringify(this.buildsCache.get(cacheKey)) !== JSON.stringify(response.value);
    this.buildsCache.set(cacheKey, response.value);
    if (changed) {
      this.emitter.emit("change");
    }
    return response.value;
  }

  async getTimeline(buildId: number): Promise<TimelineNode[]> {
    const proj = encodeURIComponent(this.project);
    const path = `${proj}/_apis/build/builds/${buildId}/timeline?api-version=7.1`;
    const response = await this.client.get<AzdoTimeline>(path);

    if (response === undefined) {
      return this.timelineCache.get(buildId)?.tree ?? [];
    }

    const cached = this.timelineCache.get(buildId);
    if (cached && cached.changeId === response.changeId) {
      return cached.tree;
    }

    const tree = buildTimelineTree(response.records);
    this.timelineCache.set(buildId, { changeId: response.changeId, tree });
    this.emitter.emit("change");
    return tree;
  }

  async getLogContent(buildId: number, logId: number): Promise<string | undefined> {
    const proj = encodeURIComponent(this.project);
    return this.client.getText(
      `${proj}/_apis/build/builds/${buildId}/logs/${logId}?api-version=7.1`
    );
  }

  async triggerRun(pipelineId: number, branch?: string): Promise<AzdoBuild> {
    const proj = encodeURIComponent(this.project);
    const body: Record<string, unknown> = {};
    if (branch) {
      body.resources = { repositories: { self: { refName: `refs/heads/${branch}` } } };
    }
    const result = await this.client.post<AzdoBuild>(
      `${proj}/_apis/pipelines/${pipelineId}/runs?api-version=7.1`,
      body
    );
    this.emitter.emit("change");
    return result;
  }

  async cancelRun(buildId: number): Promise<void> {
    const proj = encodeURIComponent(this.project);
    await this.client.patch(
      `${proj}/_apis/build/builds/${buildId}?api-version=7.1`,
      { status: "cancelling" }
    );
    this.emitter.emit("change");
  }

  async retryRun(buildId: number): Promise<void> {
    const proj = encodeURIComponent(this.project);
    await this.client.patch(
      `${proj}/_apis/build/builds/${buildId}?retry=true&api-version=7.1`,
      {}
    );
    this.emitter.emit("change");
  }

  startPolling(activeRunIds: Set<number>): void {
    this.stopPolling();

    // Poll for new runs every 30s
    const runsTimer = setInterval(() => {
      this.getPipelines().catch(() => {});
    }, 30_000);
    this.pollingTimers.push(runsTimer);

    // Poll active runs every 2s
    for (const buildId of activeRunIds) {
      const timer = setInterval(() => {
        this.getTimeline(buildId).catch(() => {});
      }, 2_000);
      this.pollingTimers.push(timer);
    }
  }

  stopPolling(): void {
    for (const timer of this.pollingTimers) {
      clearInterval(timer);
    }
    this.pollingTimers = [];
  }

  onDidChange(listener: () => void): void {
    this.emitter.on("change", listener);
  }

  removeChangeListener(listener: () => void): void {
    this.emitter.off("change", listener);
  }

  dispose(): void {
    this.stopPolling();
    this.emitter.removeAllListeners();
  }
}
