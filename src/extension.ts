import * as vscode from "vscode";
import { AzdoAuthService } from "./auth/auth";
import { AzdoClient } from "./api/azdo-client";
import { parseAzdoRemoteUrl, type AzdoRepoContext } from "./git/repository";
import { PipelineService } from "./services/pipelineService";
import { PipelinesTreeDataProvider } from "./treeViews/pipelinesTreeDataProvider";
import { CurrentBranchTreeDataProvider } from "./treeViews/currentBranchTreeDataProvider";
import {
  LogContentProvider,
  LOG_URI_SCHEME,
  encodeLogUri,
} from "./logs/logContentProvider";
import { LogFoldingProvider } from "./logs/foldingProvider";
import { LogSymbolProvider } from "./logs/symbolProvider";
import { applyLogDecorations, disposeDecorationCache } from "./logs/decorationProvider";

interface GitExtensionApi {
  getAPI(version: number): GitApi;
}

interface GitApi {
  repositories: GitRepository[];
  onDidOpenRepository: vscode.Event<GitRepository>;
  onDidCloseRepository: vscode.Event<GitRepository>;
}

interface GitRepository {
  state: {
    HEAD: { name?: string } | undefined;
    remotes: { name: string; fetchUrl?: string; pushUrl?: string }[];
    onDidChange: vscode.Event<void>;
  };
  rootUri: vscode.Uri;
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const { initLog } = await import("./log");
  const log = initLog(context);
  log.info("Azure DevOps Pipelines Enhanced activating...");

  const auth = new AzdoAuthService();
  const services = new Map<string, { service: PipelineService; context: AzdoRepoContext }>();
  let pipelinesTree: PipelinesTreeDataProvider | undefined;
  let currentBranchTree: CurrentBranchTreeDataProvider | undefined;

  await vscode.commands.executeCommand("setContext", "azdo-pipelines.signed-in", false);
  await vscode.commands.executeCommand("setContext", "azdo-pipelines.has-repos", false);

  context.subscriptions.push(
    vscode.commands.registerCommand("azdo-pipelines.sign-in", async () => {
      const session = await auth.signIn();
      if (session) {
        await vscode.commands.executeCommand("setContext", "azdo-pipelines.signed-in", true);
        await initializeServices();
      }
    })
  );

  context.subscriptions.push(auth.onDidChangeSession(async () => {
    const isSignedIn = await auth.getSession(true) !== undefined;
    await vscode.commands.executeCommand("setContext", "azdo-pipelines.signed-in", isSignedIn);
    if (isSignedIn) {
      await initializeServices();
    }
  }));

  function detectAzdoRepos(): { context: AzdoRepoContext; repo: GitRepository }[] {
    const gitExtension = vscode.extensions.getExtension<GitExtensionApi>("vscode.git");
    if (!gitExtension?.isActive) {
      return [];
    }

    const git = gitExtension.exports.getAPI(1);
    const results: { context: AzdoRepoContext; repo: GitRepository }[] = [];

    for (const repo of git.repositories) {
      for (const remote of repo.state.remotes) {
        const url = remote.fetchUrl ?? remote.pushUrl;
        if (!url) {
          continue;
        }
        const parsed = parseAzdoRemoteUrl(url);
        if (parsed) {
          results.push({ context: parsed, repo });
          break;
        }
      }
    }

    return results;
  }

  // Track raw log content for ANSI decoration (keyed by URI string)
  const rawLogCache = new Map<string, string>();

  async function initializeServices(): Promise<void> {
    // Dispose old services
    for (const { service } of services.values()) {
      service.dispose();
    }
    services.clear();

    // Dispose old tree providers to avoid stale listeners
    pipelinesTree?.dispose();
    currentBranchTree?.dispose();
    pipelinesTree = undefined;
    currentBranchTree = undefined;

    const repos = detectAzdoRepos();
    const hasRepos = repos.length > 0;
    await vscode.commands.executeCommand("setContext", "azdo-pipelines.has-repos", hasRepos);

    if (!hasRepos) {
      return;
    }

    for (const { context: repoCtx, repo } of repos) {
      const key = `${repoCtx.org}/${repoCtx.project}`;
      if (services.has(key)) {
        continue;
      }

      log.info(`Detected repo: org=${repoCtx.org}, project=${repoCtx.project}, repo=${repoCtx.repo}`);
      const client = new AzdoClient(repoCtx.org, () => auth.getToken());
      const service = new PipelineService(client, repoCtx.project, repoCtx.repo);
      services.set(key, { service, context: repoCtx });

      context.subscriptions.push(
        repo.state.onDidChange(() => {
          const branchName = repo.state.HEAD?.name;
          currentBranchTree?.setBranch(branchName);
        })
      );
    }

    // Always recreate tree providers so they register fresh listeners on new services
    pipelinesTree = new PipelinesTreeDataProvider(services);
    context.subscriptions.push(
      vscode.window.registerTreeDataProvider("azdo-pipelines.pipelines", pipelinesTree)
    );

    currentBranchTree = new CurrentBranchTreeDataProvider(services);
    context.subscriptions.push(
      vscode.window.registerTreeDataProvider("azdo-pipelines.current-branch", currentBranchTree)
    );

    if (repos.length > 0) {
      currentBranchTree.setBranch(repos[0].repo.state.HEAD?.name);
    }

    for (const { service } of services.values()) {
      try {
        await service.resolveRepositoryId();
        await service.getPipelines();
      } catch (e) {
        log.error("Initial setup failed:", e instanceof Error ? e.message : String(e));
        // Don't start polling if initial fetch fails
        return;
      }
    }

    for (const { service } of services.values()) {
      service.startPolling();
    }
  }

  const findService = (org: string, project: string): PipelineService | undefined => {
    const key = `${org}/${project}`;
    return services.get(key)?.service;
  };

  const logProvider = new LogContentProvider(findService);
  context.subscriptions.push(
    vscode.workspace.registerTextDocumentContentProvider(LOG_URI_SCHEME, logProvider)
  );

  const logSelector = { scheme: LOG_URI_SCHEME };
  context.subscriptions.push(
    vscode.languages.registerFoldingRangeProvider(logSelector, new LogFoldingProvider())
  );
  context.subscriptions.push(
    vscode.languages.registerDocumentSymbolProvider(logSelector, new LogSymbolProvider())
  );

  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor((editor) => {
      if (editor?.document.uri.scheme === LOG_URI_SCHEME) {
        const rawLog = rawLogCache.get(editor.document.uri.toString());
        if (rawLog) {
          applyLogDecorations(editor, rawLog);
        }
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("azdo-pipelines.refresh", () => {
      pipelinesTree?.refresh();
      currentBranchTree?.refresh();
      for (const { service } of services.values()) {
        service.getPipelines().catch(() => {});
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("azdo-pipelines.open-in-browser",
      (node: { build?: { _links: { web: { href: string } } }; pipeline?: { id: number }; org?: string; project?: string }) => {
        if (node.build) {
          vscode.env.openExternal(vscode.Uri.parse(node.build._links.web.href));
        } else if (node.pipeline && node.org && node.project) {
          const url = `https://dev.azure.com/${encodeURIComponent(node.org)}/${encodeURIComponent(node.project)}/_build?definitionId=${node.pipeline.id}`;
          vscode.env.openExternal(vscode.Uri.parse(url));
        }
      }
    )
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("azdo-pipelines.open-log", async (org: string, project: string, buildId: number, logId: number) => {
      // Fetch raw log for ANSI decoration before opening the document
      const service = findService(org, project);
      if (service) {
        const rawLog = await service.getLogContent(buildId, logId);
        if (rawLog) {
          const uri = encodeLogUri(org, project, buildId, logId);
          rawLogCache.set(uri.toString(), rawLog);
          const doc = await vscode.workspace.openTextDocument(uri);
          const editor = await vscode.window.showTextDocument(doc, { preview: true });
          applyLogDecorations(editor, rawLog);
        }
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("azdo-pipelines.trigger-run", async (node: { pipeline?: { id: number }; org?: string; project?: string }) => {
      if (!node.pipeline || !node.org || !node.project) { return; }
      const service = findService(node.org, node.project);
      if (!service) { return; }

      const branch = await vscode.window.showInputBox({
        prompt: "Branch to run pipeline on (leave empty for default)",
        placeHolder: "main",
      });

      try {
        await service.triggerRun(node.pipeline.id, branch || undefined);
        vscode.window.showInformationMessage(`Pipeline run triggered for ${node.pipeline.id}`);
        pipelinesTree?.refresh();
        currentBranchTree?.refresh();
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        vscode.window.showErrorMessage(`Failed to trigger run: ${msg}`);
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("azdo-pipelines.cancel-run", async (node: { build?: { id: number }; org?: string; project?: string }) => {
      if (!node.build || !node.org || !node.project) { return; }
      const service = findService(node.org, node.project);
      if (!service) { return; }

      const confirm = await vscode.window.showWarningMessage(
        `Cancel run #${node.build.id}?`, { modal: true }, "Cancel Run"
      );
      if (confirm !== "Cancel Run") { return; }

      try {
        await service.cancelRun(node.build.id);
        vscode.window.showInformationMessage(`Run #${node.build.id} cancelled`);
        pipelinesTree?.refresh();
        currentBranchTree?.refresh();
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        vscode.window.showErrorMessage(`Failed to cancel run: ${msg}`);
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("azdo-pipelines.rerun", async (node: { build?: { id: number }; org?: string; project?: string }) => {
      if (!node.build || !node.org || !node.project) { return; }
      const service = findService(node.org, node.project);
      if (!service) { return; }

      try {
        await service.retryRun(node.build.id);
        vscode.window.showInformationMessage(`Re-run triggered for #${node.build.id}`);
        pipelinesTree?.refresh();
        currentBranchTree?.refresh();
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        vscode.window.showErrorMessage(`Failed to re-run: ${msg}`);
      }
    })
  );

  const session = await auth.getSession(true);
  if (session) {
    await vscode.commands.executeCommand("setContext", "azdo-pipelines.signed-in", true);
    await initializeServices();
  }
}

export function deactivate(): void {
  disposeDecorationCache();
  // Note: PipelineService polling timers and tree providers are cleaned up
  // via context.subscriptions disposal and the initializeServices dispose calls.
  // For any services not in subscriptions, VS Code process exit handles cleanup.
}
