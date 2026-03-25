import * as vscode from "vscode";

export function activate(context: vscode.ExtensionContext): void {
  console.log("Azure DevOps Pipelines Enhanced is now active");
}

export function deactivate(): void {
  // cleanup
}
