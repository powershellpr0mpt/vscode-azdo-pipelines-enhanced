import * as vscode from "vscode";
import type { PipelineService } from "../services/pipelineService";
import { stripCommandMarkers } from "./logParser";

export const LOG_URI_SCHEME = "azdo-pipeline-log";

export function encodeLogUri(org: string, project: string, buildId: number, logId: number): vscode.Uri {
  return vscode.Uri.parse(`${LOG_URI_SCHEME}://log/${encodeURIComponent(org)}/${encodeURIComponent(project)}/${buildId}/${logId}`);
}

export function decodeLogUri(uri: vscode.Uri): { org: string; project: string; buildId: number; logId: number } {
  const parts = uri.path.split("/").filter(Boolean);
  const buildId = parseInt(parts[2], 10);
  const logId = parseInt(parts[3], 10);
  if (!Number.isFinite(buildId) || !Number.isFinite(logId)) {
    throw new Error(`Invalid log URI: buildId=${parts[2]}, logId=${parts[3]}`);
  }
  return {
    org: decodeURIComponent(parts[0]),
    project: decodeURIComponent(parts[1]),
    buildId,
    logId,
  };
}

export class LogContentProvider implements vscode.TextDocumentContentProvider {
  private readonly _onDidChange = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange = this._onDidChange.event;

  constructor(
    private readonly findService: (org: string, project: string) => PipelineService | undefined
  ) {}

  async provideTextDocumentContent(uri: vscode.Uri): Promise<string> {
    const { org, project, buildId, logId } = decodeLogUri(uri);
    const service = this.findService(org, project);
    if (!service) {
      return "Error: No pipeline service available.";
    }

    const content = await service.getLogContent(buildId, logId);
    if (!content) {
      return "Log not available.";
    }

    // Strip ANSI escape codes and Azure DevOps "##[...]" command markers from the
    // text content — colouring for both is applied separately via decorations.
    return stripCommandMarkers(content.replace(/\x1b\[[0-9;]*m/g, ""));
  }

  dispose(): void {
    this._onDidChange.dispose();
  }
}
