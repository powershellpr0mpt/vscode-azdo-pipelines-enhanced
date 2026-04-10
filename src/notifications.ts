import * as vscode from "vscode";
import type { AzdoBuild } from "./api/types";

/**
 * Tracks build status transitions and shows desktop notifications
 * when a build on the current branch completes.
 */
// Strip $() codicon sequences from untrusted API text (WHX-008)
function sanitize(text: string): string {
  return text.replace(/\$\([^)]*\)/g, "");
}

export class BuildNotifier {
  // Track builds we've already notified about to avoid duplicates
  private notifiedBuilds = new Set<number>();
  // Track builds that were in-progress so we only notify on transitions
  private trackedInProgress = new Set<number>();

  notify(builds: AzdoBuild[], currentBranch: string | undefined): void {
    if (!currentBranch) {
      return;
    }

    const branchRef = `refs/heads/${currentBranch}`;

    for (const build of builds) {
      // Only care about builds on the current branch
      if (build.sourceBranch !== branchRef) {
        continue;
      }

      // Track in-progress builds
      if (build.status === "inProgress" || build.status === "notStarted") {
        this.trackedInProgress.add(build.id);
        continue;
      }

      // Only notify for builds that transitioned from in-progress to completed
      if (build.status === "completed" && this.trackedInProgress.has(build.id) && !this.notifiedBuilds.has(build.id)) {
        this.notifiedBuilds.add(build.id);
        this.trackedInProgress.delete(build.id);
        this.showNotification(build);
      }
    }

    // Cap both sets to prevent unbounded growth (WHX-003/WHX-010)
    if (this.notifiedBuilds.size > 100) {
      const oldest = this.notifiedBuilds.values().next().value;
      if (oldest !== undefined) {
        this.notifiedBuilds.delete(oldest);
      }
    }
    if (this.trackedInProgress.size > 100) {
      const oldest = this.trackedInProgress.values().next().value;
      if (oldest !== undefined) {
        this.trackedInProgress.delete(oldest);
      }
    }
  }

  private showNotification(build: AzdoBuild): void {
    const name = sanitize(build.definition.name);
    const number = sanitize(build.buildNumber);
    const duration = this.formatDuration(build);

    let message: string;
    let fn: typeof vscode.window.showInformationMessage;

    switch (build.result) {
      case "succeeded":
        message = `$(pass) ${name} #${number} succeeded${duration}`;
        fn = vscode.window.showInformationMessage;
        break;
      case "failed":
        message = `$(error) ${name} #${number} failed${duration}`;
        fn = vscode.window.showErrorMessage;
        break;
      case "partiallySucceeded":
        message = `$(warning) ${name} #${number} partially succeeded${duration}`;
        fn = vscode.window.showWarningMessage;
        break;
      case "canceled":
        message = `$(circle-slash) ${name} #${number} was canceled`;
        fn = vscode.window.showWarningMessage;
        break;
      default:
        message = `${name} #${number} completed`;
        fn = vscode.window.showInformationMessage;
    }

    fn(message, "Open in Browser").then((action) => {
      if (action === "Open in Browser") {
        const url = build._links?.web?.href;
        if (url && (url.startsWith("https://dev.azure.com/") || /^https:\/\/[^.]+\.visualstudio\.com\//.test(url))) {
          vscode.env.openExternal(vscode.Uri.parse(url));
        }
      }
    });
  }

  private formatDuration(build: AzdoBuild): string {
    if (!build.startTime || !build.finishTime) {
      return "";
    }
    const ms = new Date(build.finishTime).getTime() - new Date(build.startTime).getTime();
    const seconds = Math.floor(ms / 1000);
    if (seconds < 60) {
      return ` (${seconds}s)`;
    }
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = seconds % 60;
    if (minutes < 60) {
      return ` (${minutes}m ${remainingSeconds}s)`;
    }
    const hours = Math.floor(minutes / 60);
    const remainingMinutes = minutes % 60;
    return ` (${hours}h ${remainingMinutes}m)`;
  }

  dispose(): void {
    this.notifiedBuilds.clear();
    this.trackedInProgress.clear();
  }
}
