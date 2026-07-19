import * as vscode from "vscode";
import type { AzdoBuild } from "./api/types";

// Strip $() codicon sequences from untrusted API text to prevent
// accidental icon injection in the status bar (WHX-008)
function sanitize(text: string): string {
  return text.replace(/\$\([^)]*\)/g, "");
}

export class PipelineStatusBar {
  private readonly item: vscode.StatusBarItem;

  constructor() {
    this.item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
    this.item.command = "azdo-pipelines.pipelines.focus";
    this.item.name = "Azure Pipelines";
    this.setIdle();
    this.item.show();
  }

  update(builds: AzdoBuild[]): void {
    if (builds.length === 0) {
      this.setIdle();
      return;
    }

    const inProgress = builds.filter((b) => b.status === "inProgress");
    const latest = builds[0]; // builds are returned newest-first from AzDO API

    if (inProgress.length > 0) {
      this.item.text = `$(loading~spin) Pipeline #${sanitize(inProgress[0].buildNumber)}`;
      this.item.tooltip = `${inProgress.length} pipeline(s) running`;
      this.item.backgroundColor = undefined;
      return;
    }

    const num = sanitize(latest.buildNumber);
    const name = sanitize(latest.definition.name);

    if (latest.status === "completed") {
      switch (latest.result) {
        case "succeeded":
          this.item.text = `$(pass) #${num}`;
          this.item.tooltip = `${name} #${num} succeeded`;
          this.item.backgroundColor = undefined;
          break;
        case "failed":
          this.item.text = `$(error) #${num}`;
          this.item.tooltip = `${name} #${num} failed`;
          this.item.backgroundColor = new vscode.ThemeColor("statusBarItem.errorBackground");
          break;
        case "partiallySucceeded":
          this.item.text = `$(warning) #${num}`;
          this.item.tooltip = `${name} #${num} partially succeeded`;
          this.item.backgroundColor = new vscode.ThemeColor("statusBarItem.warningBackground");
          break;
        case "canceled":
          this.item.text = `$(circle-slash) #${num}`;
          this.item.tooltip = `${name} #${num} canceled`;
          this.item.backgroundColor = undefined;
          break;
        default:
          this.item.text = `$(question) #${num}`;
          this.item.tooltip = `${name} #${num}`;
          this.item.backgroundColor = undefined;
      }
      return;
    }

    // notStarted, postponed, etc.
    this.item.text = `$(watch) #${num}`;
    this.item.tooltip = `${name} #${num} queued`;
    this.item.backgroundColor = undefined;
  }

  private setIdle(): void {
    this.item.text = "$(rocket) Pipelines";
    this.item.tooltip = "Azure Pipelines — no recent builds";
    this.item.backgroundColor = undefined;
  }

  reset(): void {
    this.setIdle();
  }

  dispose(): void {
    this.item.dispose();
  }
}
