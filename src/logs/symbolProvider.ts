import * as vscode from "vscode";
import { parseAnsiLog } from "./logParser";

/**
 * Populates the breadcrumb / outline with Azure DevOps "##[group]" headers.
 * The displayed document has the markers stripped, so groups are derived from
 * the cached raw log. Line indices align with the document because stripping
 * markers never removes whole lines.
 */
export class LogSymbolProvider implements vscode.DocumentSymbolProvider {
  constructor(private readonly getRawLog: (uri: string) => string | undefined) {}

  provideDocumentSymbols(document: vscode.TextDocument): vscode.DocumentSymbol[] {
    const raw = this.getRawLog(document.uri.toString());
    if (!raw) {
      return [];
    }

    const symbols: vscode.DocumentSymbol[] = [];

    for (const line of parseAnsiLog(raw)) {
      if (!line.groupStart) {
        continue;
      }
      const index = line.lineNumber - 1;
      if (index >= document.lineCount) {
        continue;
      }
      const text = document.lineAt(index).text;
      const name = (line.groupName ?? "").trim() || "Group";
      const range = new vscode.Range(index, 0, index, text.length);
      symbols.push(
        new vscode.DocumentSymbol(name, "", vscode.SymbolKind.Namespace, range, range)
      );
    }

    return symbols;
  }
}
