import * as vscode from "vscode";
import { parseAnsiLog } from "./logParser";

/**
 * Provides collapsible regions for Azure DevOps "##[group]" / "##[endgroup]"
 * blocks. The displayed document has the markers stripped, so folding is
 * computed from the cached raw log (which still contains them). Raw and
 * displayed line indices stay aligned because stripping never removes lines.
 */
export class LogFoldingProvider implements vscode.FoldingRangeProvider {
  constructor(private readonly getRawLog: (uri: string) => string | undefined) {}

  provideFoldingRanges(document: vscode.TextDocument): vscode.FoldingRange[] {
    const raw = this.getRawLog(document.uri.toString());
    if (!raw) {
      return [];
    }

    const ranges: vscode.FoldingRange[] = [];
    const stack: number[] = [];

    for (const line of parseAnsiLog(raw)) {
      const index = line.lineNumber - 1;
      if (line.groupStart) {
        stack.push(index);
      } else if (line.groupEnd && stack.length > 0) {
        const start = stack.pop()!;
        if (index > start && index < document.lineCount) {
          ranges.push(new vscode.FoldingRange(start, index, vscode.FoldingRangeKind.Region));
        }
      }
    }

    return ranges;
  }
}
