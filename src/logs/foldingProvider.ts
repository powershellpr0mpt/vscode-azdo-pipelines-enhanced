import * as vscode from "vscode";

const GROUP_START = /^##\[group\]/;
const GROUP_END = /^##\[endgroup\]/;

export class LogFoldingProvider implements vscode.FoldingRangeProvider {
  provideFoldingRanges(document: vscode.TextDocument): vscode.FoldingRange[] {
    const ranges: vscode.FoldingRange[] = [];
    const stack: number[] = [];

    for (let i = 0; i < document.lineCount; i++) {
      const line = document.lineAt(i).text;
      if (GROUP_START.test(line)) {
        stack.push(i);
      } else if (GROUP_END.test(line) && stack.length > 0) {
        const start = stack.pop()!;
        ranges.push(new vscode.FoldingRange(start, i, vscode.FoldingRangeKind.Region));
      }
    }

    return ranges;
  }
}
