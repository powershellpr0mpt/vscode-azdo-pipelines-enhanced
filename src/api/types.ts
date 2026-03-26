export interface AzdoPipelineRef {
  id: number;
  name: string;
  folder: string;
  revision: number;
}

export interface AzdoPipelinesResponse {
  count: number;
  value: AzdoPipelineRef[];
}

export interface AzdoBuild {
  id: number;
  buildNumber: string;
  status: "all" | "cancelling" | "completed" | "inProgress" | "none" | "notStarted" | "postponed";
  result: "canceled" | "failed" | "none" | "partiallySucceeded" | "succeeded" | undefined;
  sourceBranch: string;
  sourceVersion: string;
  definition: { id: number; name: string };
  project: { id: string; name: string };
  requestedFor: { displayName: string };
  startTime: string | undefined;
  finishTime: string | undefined;
  queueTime: string;
  triggerInfo: Record<string, string>;
  repository: { id: string; name: string; type: string };
  _links: { web: { href: string } };
}

export interface AzdoBuildsResponse {
  count: number;
  value: AzdoBuild[];
}

export interface AzdoTimelineRecord {
  id: string;
  parentId: string | undefined;
  type: "Stage" | "Phase" | "Job" | "Task" | "Checkpoint" | "CheckpointApproval" | string;
  name: string;
  state: "completed" | "inProgress" | "pending" | string;
  result: "abandoned" | "canceled" | "failed" | "skipped" | "succeeded" | "succeededWithIssues" | undefined;
  startTime: string | undefined;
  finishTime: string | undefined;
  order: number;
  log: { id: number; url: string } | undefined;
  identifier: string | undefined;
}

export interface AzdoTimeline {
  records: AzdoTimelineRecord[];
  id: string;
  changeId: number;
  lastChangedBy: string;
  lastChangedOn: string;
}

export interface AzdoGitRepository {
  id: string;
  name: string;
  project: { id: string; name: string };
}
