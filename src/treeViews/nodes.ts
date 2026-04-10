import type { AzdoPipelineRef, AzdoBuild } from "../api/types";
import type { TimelineNode } from "../model/types";

export interface TreeNode {
  id: string;
  label: string;
  description?: string;
  tooltip?: string;
  contextValue: string;
  collapsibleState: "collapsed" | "expanded" | "none";
  iconId?: string;
  iconColor?: string;
  command?: {
    command: string;
    title: string;
    arguments?: unknown[];
  };
  pipeline?: AzdoPipelineRef;
  build?: AzdoBuild;
  timelineNode?: TimelineNode;
  buildId?: number;
  org?: string;
  project?: string;
}

interface IconInfo { id: string; color: string; }

function getRunStatusIcon(status: string, result: string | undefined): IconInfo {
  if (status === "inProgress" || status === "cancelling") {
    return { id: "loading~spin", color: "charts.blue" };
  }
  if (status === "notStarted" || status === "postponed") {
    return { id: "watch", color: "charts.foreground" };
  }
  if (status === "completed") {
    switch (result) {
      case "succeeded": return { id: "pass", color: "testing.iconPassed" };
      case "failed": return { id: "error", color: "testing.iconFailed" };
      case "partiallySucceeded": return { id: "warning", color: "charts.yellow" };
      case "canceled": return { id: "circle-slash", color: "charts.foreground" };
      default: return { id: "question", color: "charts.foreground" };
    }
  }
  return { id: "question", color: "charts.foreground" };
}

function getTimelineStatusIcon(state: string, result: string | undefined): IconInfo {
  if (state === "inProgress") {
    return { id: "loading~spin", color: "charts.blue" };
  }
  if (state === "pending") {
    return { id: "watch", color: "charts.foreground" };
  }
  if (state === "completed") {
    switch (result) {
      case "succeeded": return { id: "pass", color: "testing.iconPassed" };
      case "failed": return { id: "error", color: "testing.iconFailed" };
      case "succeededWithIssues": return { id: "warning", color: "charts.yellow" };
      case "canceled":
      case "abandoned": return { id: "circle-slash", color: "charts.foreground" };
      case "skipped": return { id: "debug-step-over", color: "charts.foreground" };
      default: return { id: "question", color: "charts.foreground" };
    }
  }
  return { id: "question", color: "charts.foreground" };
}

function formatDuration(startTime: string | undefined, finishTime: string | undefined): string {
  if (!startTime || !finishTime) {
    return "";
  }
  const ms = new Date(finishTime).getTime() - new Date(startTime).getTime();
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) {
    return `${seconds}s`;
  }
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  if (minutes < 60) {
    return `${minutes}m ${remainingSeconds}s`;
  }
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return `${hours}h ${remainingMinutes}m`;
}

function formatRelativeTime(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) {
    return "just now";
  }
  if (minutes < 60) {
    return `${minutes}m ago`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours}h ago`;
  }
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function shortBranch(sourceBranch: string): string {
  return sourceBranch.replace(/^refs\/heads\//, "");
}

export function createPipelineNode(
  pipeline: AzdoPipelineRef,
  org: string,
  project: string
): TreeNode {
  return {
    id: `pipeline:${org}/${project}/${pipeline.id}`,
    label: pipeline.name,
    contextValue: "pipeline",
    collapsibleState: "collapsed",
    iconId: "rocket",
    pipeline,
    org,
    project,
  };
}

export function createRunNode(build: AzdoBuild, org?: string, project?: string): TreeNode {
  const branch = shortBranch(build.sourceBranch);
  const time = build.finishTime ?? build.startTime ?? build.queueTime;
  const commitMessage = build.triggerInfo?.["ci.message"]?.split("\n")[0] ?? "";

  const label = `#${build.buildNumber}`;
  const description = commitMessage
    ? `${commitMessage} (${branch}, ${formatRelativeTime(time)})`
    : `${branch}, ${formatRelativeTime(time)}`;

  return {
    id: `run:${build.project.name}/${build.definition.id}/${build.id}`,
    label,
    description,
    tooltip: `${build.definition.name} #${build.buildNumber}\nBranch: ${branch}\nStatus: ${build.status}${build.result ? ` (${build.result})` : ""}\nRequested by: ${build.requestedFor.displayName}`,
    contextValue: "run",
    collapsibleState: build.status === "completed" ? "collapsed" : "expanded",
    iconId: getRunStatusIcon(build.status, build.result).id,
    iconColor: getRunStatusIcon(build.status, build.result).color,
    build,
    buildId: build.id,
    org,
    project,
  };
}

function timelineContextValue(type: string): string {
  switch (type) {
    case "Stage": return "stage";
    case "Phase":
    case "Job": return "job";
    case "Task": return "task";
    default: return "timeline";
  }
}

export function createTimelineNode(node: TimelineNode, buildId: number, org?: string, project?: string): TreeNode {
  const record = node.record;
  const hasChildren = node.children.length > 0;
  const duration = formatDuration(record.startTime, record.finishTime);

  const treeNode: TreeNode = {
    id: `timeline:${buildId}/${record.id}`,
    label: record.name,
    description: duration || undefined,
    contextValue: timelineContextValue(record.type),
    collapsibleState: hasChildren ? "collapsed" : "none",
    iconId: getTimelineStatusIcon(record.state, record.result).id,
    iconColor: getTimelineStatusIcon(record.state, record.result).color,
    timelineNode: node,
    buildId,
    org,
    project,
  };

  if (record.type === "Task" && record.log) {
    treeNode.command = {
      command: "azdo-pipelines.open-log",
      title: "Open Log",
      arguments: [org, project, buildId, record.log.id],
    };
  }

  return treeNode;
}
