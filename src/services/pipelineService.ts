import { EventEmitter } from "events";
import type { AzdoClient } from "../api/azdo-client";
import type {
  AzdoPipelineRef,
  AzdoPipelinesResponse,
  AzdoBuild,
  AzdoBuildsResponse,
  AzdoTimeline,
} from "../api/types";
import { buildTimelineTree, type TimelineNode } from "../model/types";
import { log } from "../log";

export class PipelineService {
  private readonly emitter = new EventEmitter();
  private pipelinesCache: AzdoPipelineRef[] | undefined;
  private static readonly BUILDS_CACHE_MAX = 100;
  private buildsCache = new Map<string, AzdoBuild[]>();
  private static readonly TIMELINE_CACHE_MAX = 50;
  private timelineCache = new Map<number, { changeId: number; tree: TimelineNode[] }>();
  private pollingTimers: ReturnType<typeof setInterval>[] = [];

  constructor(
    private readonly client: AzdoClient,
    private readonly project: string,
  ) {
    this.emitter.setMaxListeners(50);
  }

  async getPipelines(): Promise<AzdoPipelineRef[]> {
    const proj = encodeURIComponent(this.project);
    const response = await this.client.get<AzdoPipelinesResponse>(
      `${proj}/_apis/pipelines?api-version=7.1`
    );

    if (response === undefined) {
      return this.pipelinesCache ?? [];
    }

    log().debug(`Fetched ${response.value.length} pipelines for ${this.project}`);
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
    if (definitionId !== undefined) {
      path += `&definitions=${definitionId}`;
    }
    if (branchName) {
      path += `&branchName=${encodeURIComponent(branchName)}`;
    }

    const cacheKey = `${definitionId ?? 0}:${branchName ?? ""}`;
    log().info(`Builds query: ${path}`);
    const response = await this.client.get<AzdoBuildsResponse>(path);

    if (response === undefined) {
      return this.buildsCache.get(cacheKey) ?? [];
    }

    log().info(`Fetched ${response.value.length} builds for ${this.project} (def=${definitionId ?? "all"}, branch=${branchName ?? "all"})`);
    const changed = JSON.stringify(this.buildsCache.get(cacheKey)) !== JSON.stringify(response.value);
    if (this.buildsCache.size >= PipelineService.BUILDS_CACHE_MAX) {
      const oldest = this.buildsCache.keys().next().value;
      if (oldest !== undefined) { this.buildsCache.delete(oldest); }
    }
    this.buildsCache.set(cacheKey, response.value);
    if (changed) {
      this.emitter.emit("change");
      this.emitter.emit("builds-changed", response.value);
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
    if (this.timelineCache.size >= PipelineService.TIMELINE_CACHE_MAX) {
      const oldest = this.timelineCache.keys().next().value;
      if (oldest !== undefined) { this.timelineCache.delete(oldest); }
    }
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

  /**
   * Smart polling loop:
   * - Every 15s: fetch latest builds to detect new/changed runs
   * - Every 5s: fetch timeline for any in-progress builds
   * - Respects rate limits: skips polls when throttled
   * - Tracks active builds automatically
   */
  startPolling(): void {
    this.stopPolling();

    // Poll builds every 15s
    const buildsTimer = setInterval(async () => {
      if (this.client.isThrottled()) {
        log().debug("Skipping builds poll — rate limited");
        return;
      }
      try {
        const pipelines = this.pipelinesCache ?? [];
        for (const pipeline of pipelines) {
          await this.getBuilds(pipeline.id);
        }
        // Also poll timelines for any in-progress builds
        await this.pollActiveTimelines();
      } catch {
        // Silently ignore polling errors
      }
    }, 15_000);
    this.pollingTimers.push(buildsTimer);

    // Poll active timelines more frequently (every 5s)
    const timelineTimer = setInterval(async () => {
      if (this.client.isThrottled()) {
        return;
      }
      try {
        await this.pollActiveTimelines();
      } catch {
        // Silently ignore polling errors
      }
    }, 5_000);
    this.pollingTimers.push(timelineTimer);
  }

  private async pollActiveTimelines(): Promise<void> {
    // Find all in-progress builds across all cached build lists
    const activeBuilds = new Set<number>();
    for (const builds of this.buildsCache.values()) {
      for (const build of builds) {
        if (build.status === "inProgress" || build.status === "notStarted") {
          activeBuilds.add(build.id);
        }
      }
    }

    for (const buildId of activeBuilds) {
      if (this.client.isThrottled()) {
        break;
      }
      await this.getTimeline(buildId);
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

  onBuildsChanged(listener: (builds: AzdoBuild[]) => void): void {
    this.emitter.on("builds-changed", listener);
  }

  dispose(): void {
    this.stopPolling();
    this.emitter.removeAllListeners();
  }
}
