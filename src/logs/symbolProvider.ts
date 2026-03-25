import * as vscode from "vscode";

const GROUP_START = /^##\[group\](.*)/;

export class LogSymbolProvider implements vscode.DocumentSymbolProvider {
  provideDocumentSymbols(document: vscode.TextDocument): vscode.DocumentSymbol[] {
    const symbols: vscode.DocumentSymbol[] = [];

    for (let i = 0; i < document.lineCount; i++) {
      const line = document.lineAt(i).text;
      const match = line.match(GROUP_START);
      if (match) {
        const name = match[1];
        const range = new vscode.Range(i, 0, i, line.length);
        symbols.push(
          new vscode.DocumentSymbol(
            name,
            "",
            vscode.SymbolKind.Function,
            range,
            range
          )
        );
      }
    }

    return symbols;
  }
}
