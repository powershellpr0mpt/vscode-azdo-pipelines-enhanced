import * as vscode from "vscode";
import type { PipelineService } from "../services/pipelineService";
import type { AzdoRepoContext } from "../git/repository";
import { NodeCache } from "./nodeCache";
import {
  createPipelineNode,
  createRunNode,
  createTimelineNode,
  type TreeNode,
} from "./nodes";

export class CurrentBranchTreeDataProvider implements vscode.TreeDataProvider<TreeNode> {
  private readonly _onDidChangeTreeData = new vscode.EventEmitter<TreeNode | undefined>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  private readonly nodeCache = new NodeCache();
  private currentBranch: string | undefined;
  private services: Map<string, { service: PipelineService; context: AzdoRepoContext }>;

  constructor(
    services: Map<string, { service: PipelineService; context: AzdoRepoContext }>,
  ) {
    this.services = services;
    this.registerListeners();
  }

  updateServices(services: Map<string, { service: PipelineService; context: AzdoRepoContext }>): void {
    this.services = services;
    this.registerListeners();
    this.refresh();
  }

  private registerListeners(): void {
    for (const { service } of this.services.values()) {
      service.onDidChange(() => this.refresh());
    }
  }

  setBranch(branchName: string | undefined): void {
    if (this.currentBranch !== branchName) {
      this.currentBranch = branchName;
      this.refresh();
    }
  }

  refresh(): void {
    this._onDidChangeTreeData.fire(undefined);
  }

  getTreeItem(element: TreeNode): vscode.TreeItem {
    const item = new vscode.TreeItem(
      element.label,
      element.collapsibleState === "collapsed"
        ? vscode.TreeItemCollapsibleState.Collapsed
        : element.collapsibleState === "expanded"
          ? vscode.TreeItemCollapsibleState.Expanded
          : vscode.TreeItemCollapsibleState.None
    );

    item.id = `cb:${element.id}`;
    item.description = element.description;
    item.tooltip = element.tooltip;
    item.contextValue = element.contextValue;

    if (element.iconId) {
      item.iconPath = element.iconColor
        ? new vscode.ThemeIcon(element.iconId, new vscode.ThemeColor(element.iconColor))
        : new vscode.ThemeIcon(element.iconId);
    }

    if (element.command) {
      item.command = element.command;
    }

    return item;
  }

  async getChildren(element?: TreeNode): Promise<TreeNode[]> {
    if (!this.currentBranch) {
      return [];
    }

    if (!element) {
      return this.getRootNodes();
    }

    if (element.contextValue === "pipeline" && element.pipeline) {
      return this.getRunNodes(element);
    }

    if (element.contextValue === "run" && element.buildId) {
      return this.getTimelineRootNodes(element);
    }

    if (element.timelineNode && element.timelineNode.children.length > 0) {
      return element.timelineNode.children.map((child) =>
        this.nodeCache.getOrCreate(createTimelineNode(child, element.buildId!, element.org, element.project))
      );
    }

    return [];
  }

  private async getRootNodes(): Promise<TreeNode[]> {
    const nodes: TreeNode[] = [];
    for (const { service, context } of this.services.values()) {
      const pipelines = await service.getPipelines();
      for (const pipeline of pipelines) {
        const branchRef = `refs/heads/${this.currentBranch}`;
        const builds = await service.getBuilds(pipeline.id, branchRef);
        if (builds.length > 0) {
          nodes.push(
            this.nodeCache.getOrCreate(
              createPipelineNode(pipeline, context.org, context.project)
            )
          );
        }
      }
    }
    return nodes;
  }

  private async getRunNodes(element: TreeNode): Promise<TreeNode[]> {
    const key = `${element.org}/${element.project}`;
    const entry = this.services.get(key);
    if (!entry) {
      return [];
    }

    const branchRef = `refs/heads/${this.currentBranch}`;
    const builds = await entry.service.getBuilds(element.pipeline!.id, branchRef);
    return builds.map((build) => this.nodeCache.getOrCreate(createRunNode(build, element.org, element.project)));
  }

  private async getTimelineRootNodes(element: TreeNode): Promise<TreeNode[]> {
    const key = `${element.org}/${element.project}`;
    const entry = this.services.get(key);
    if (!entry) {
      return [];
    }

    const tree = await entry.service.getTimeline(element.buildId!);
    if (tree.length === 0) {
      return [];
    }

    if (tree.length === 1 && tree[0].record.name === "__default") {
      return tree[0].children.map((child) =>
        this.nodeCache.getOrCreate(createTimelineNode(child, element.buildId!, element.org, element.project))
      );
    }
    return tree.map((node) =>
      this.nodeCache.getOrCreate(createTimelineNode(node, element.buildId!, element.org, element.project))
    );
  }

  dispose(): void {
    this._onDidChangeTreeData.dispose();
  }
}
