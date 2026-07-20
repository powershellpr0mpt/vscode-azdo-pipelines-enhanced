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
import { PipelineStatusBar } from "./statusBar";
import { BuildNotifier } from "./notifications";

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
  auth.setLogger(log);
  const services = new Map<string, { service: PipelineService; context: AzdoRepoContext }>();
  let currentBranch: string | undefined;

  // Status bar and notifications
  const statusBar = new PipelineStatusBar();
  context.subscriptions.push(statusBar);
  const notifier = new BuildNotifier();
  context.subscriptions.push(notifier);

  // Create tree providers ONCE at activation — they reference the services map
  // which gets updated by initializeServices(). Don't re-register on each sign-in.
  const pipelinesTree = new PipelinesTreeDataProvider(services);
  context.subscriptions.push(
    vscode.window.registerTreeDataProvider("azdo-pipelines.pipelines", pipelinesTree)
  );

  const currentBranchTree = new CurrentBranchTreeDataProvider(services);
  context.subscriptions.push(
    vscode.window.registerTreeDataProvider("azdo-pipelines.current-branch", currentBranchTree)
  );

  let initializingOrFailed = false; // Guard against 401 → clearSession → reinitialize loop

  await vscode.commands.executeCommand("setContext", "azdo-pipelines.signed-in", false);
  await vscode.commands.executeCommand("setContext", "azdo-pipelines.has-repos", false);

  context.subscriptions.push(
    vscode.commands.registerCommand("azdo-pipelines.sign-in", async () => {
      initializingOrFailed = false; // User explicitly signed in — reset the guard
      const session = await auth.signIn();
      if (session) {
        await vscode.commands.executeCommand("setContext", "azdo-pipelines.signed-in", true);
        await initializeServices();
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("azdo-pipelines.sign-out", async () => {
      initializingOrFailed = false;
      await auth.signOut();

      // Tear down all per-org services and stop polling.
      for (const { service } of services.values()) {
        service.dispose();
      }
      services.clear();

      await vscode.commands.executeCommand("setContext", "azdo-pipelines.signed-in", false);
      await vscode.commands.executeCommand("setContext", "azdo-pipelines.has-repos", false);
      statusBar.reset();
      pipelinesTree.refresh();
      currentBranchTree.refresh();

      vscode.window.showInformationMessage(
        "Azure Pipelines: signed out. Use \"Sign In to Azure DevOps\" to connect with a different account.",
        "Sign In to Azure DevOps"
      ).then((action) => {
        if (action === "Sign In to Azure DevOps") {
          vscode.commands.executeCommand("azdo-pipelines.sign-in");
        }
      });
    })
  );

  // Session changes are handled explicitly by the sign-in command,
  // not reactively via onDidChangeSession (which caused 401 loops)

  function detectAzdoRepos(): { context: AzdoRepoContext; repo: GitRepository; remoteName: string }[] {
    const gitExtension = vscode.extensions.getExtension<GitExtensionApi>("vscode.git");
    if (!gitExtension?.isActive) {
      return [];
    }

    const git = gitExtension.exports.getAPI(1);
    const results: { context: AzdoRepoContext; repo: GitRepository; remoteName: string }[] = [];

    for (const repo of git.repositories) {
      for (const remote of repo.state.remotes) {
        const url = remote.fetchUrl ?? remote.pushUrl;
        if (!url) {
          continue;
        }
        const parsed = parseAzdoRemoteUrl(url);
        if (parsed) {
          results.push({ context: parsed, repo, remoteName: remote.name });
          // Don't break — detect ALL AzDO remotes, not just the first
        }
      }
    }

    return results;
  }

  const SELECTED_ORGS_KEY = "azdo-pipelines.selectedOrgs";

  function getSavedOrgSelection(): string[] | undefined {
    return context.workspaceState.get<string[]>(SELECTED_ORGS_KEY);
  }

  async function saveOrgSelection(keys: string[]): Promise<void> {
    await context.workspaceState.update(SELECTED_ORGS_KEY, keys);
  }

  async function clearOrgSelection(): Promise<void> {
    await context.workspaceState.update(SELECTED_ORGS_KEY, undefined);
  }

  async function pickAzdoRepos(
    allRepos: { context: AzdoRepoContext; repo: GitRepository; remoteName: string }[],
    forcePrompt: boolean = false
  ): Promise<{ context: AzdoRepoContext; repo: GitRepository; remoteName: string }[]> {
    const uniqueOrgs = new Map<string, typeof allRepos>();
    for (const entry of allRepos) {
      const key = `${entry.context.org}/${entry.context.project}`;
      if (!uniqueOrgs.has(key)) {
        uniqueOrgs.set(key, []);
      }
      uniqueOrgs.get(key)!.push(entry);
    }

    // Single org — use it directly, no prompt needed
    if (uniqueOrgs.size <= 1) {
      return allRepos;
    }

    // Check saved selection (unless force-prompted)
    if (!forcePrompt) {
      const saved = getSavedOrgSelection();
      if (saved && saved.length > 0) {
        // Verify saved keys still exist in detected repos
        const validKeys = saved.filter((k) => uniqueOrgs.has(k));
        if (validKeys.length > 0) {
          log.info(`Using saved org selection: ${validKeys.join(", ")}`);
          const validSet = new Set(validKeys);
          return allRepos.filter((entry) => {
            const key = `${entry.context.org}/${entry.context.project}`;
            return validSet.has(key);
          });
        }
      }
    }

    // Show picker
    const picks = Array.from(uniqueOrgs.entries()).map(([key, entries]) => ({
      label: key,
      description: `remote: ${entries.map((e) => e.remoteName).join(", ")}`,
      key,
      picked: true, // pre-select all by default
    }));

    const selected = await vscode.window.showQuickPick(picks, {
      canPickMany: true,
      placeHolder: "Select which Azure DevOps organizations to connect to",
      title: "Azure Pipelines: Select Organizations",
      ignoreFocusOut: true, // keeps the picker open when focus is lost
    });

    if (!selected || selected.length === 0) {
      // User cancelled — show a hint about how to re-trigger
      vscode.window.showInformationMessage(
        "No Azure DevOps organization selected. Use the command palette to select one.",
        "Select Organization"
      ).then((action) => {
        if (action === "Select Organization") {
          vscode.commands.executeCommand("azdo-pipelines.select-org");
        }
      });
      return [];
    }

    // Save selection for next time
    const selectedKeys = selected.map((s) => s.key);
    await saveOrgSelection(selectedKeys);

    const selectedSet = new Set(selectedKeys);
    return allRepos.filter((entry) => {
      const key = `${entry.context.org}/${entry.context.project}`;
      return selectedSet.has(key);
    });
  }

  // Track raw log content for ANSI decoration (keyed by URI string)
  // Capped at 20 entries to prevent unbounded memory growth (WHX-003)
  const RAW_LOG_CACHE_MAX = 20;
  const rawLogCache = new Map<string, string>();

  function rawLogCacheSet(key: string, value: string): void {
    if (rawLogCache.size >= RAW_LOG_CACHE_MAX) {
      // Evict oldest entry (first key in insertion order)
      const oldest = rawLogCache.keys().next().value;
      if (oldest !== undefined) {
        rawLogCache.delete(oldest);
      }
    }
    rawLogCache.set(key, value);
  }

  async function initializeServices(forceOrgPrompt: boolean = false): Promise<void> {
    initializingOrFailed = true; // Prevent re-entry from session change events

    // Dispose old services but keep the tree providers (they're registered once)
    for (const { service } of services.values()) {
      service.dispose();
    }
    services.clear();

    const allRepos = detectAzdoRepos();
    const hasRepos = allRepos.length > 0;
    log.info(`Setting context: has-repos=${hasRepos}, signed-in=true`);
    await vscode.commands.executeCommand("setContext", "azdo-pipelines.has-repos", hasRepos);
    await vscode.commands.executeCommand("setContext", "azdo-pipelines.signed-in", true);

    if (!hasRepos) {
      return;
    }

    const repos = await pickAzdoRepos(allRepos, forceOrgPrompt);

    // Build a map of workspace folder URI → git repo for branch tracking
    const folderRepoMap = new Map<string, GitRepository>();

    for (const { context: repoCtx, repo, remoteName } of repos) {
      const key = `${repoCtx.org}/${repoCtx.project}`;

      // Track this folder's repo for branch detection
      folderRepoMap.set(repo.rootUri.toString(), repo);

      if (services.has(key)) {
        log.info(`Workspace folder: ${repoCtx.repo} (remote: ${remoteName}) → org ${key} (already connected)`);
        continue;
      }

      log.info(`Connecting to org: ${key} via repo ${repoCtx.repo} (remote: ${remoteName})`);
      const client = new AzdoClient(repoCtx.org, () => auth.getToken(), undefined, () => auth.clearSession());
      const service = new PipelineService(client, repoCtx.project);
      services.set(key, { service, context: repoCtx });

      // Wire build changes to status bar and notifications
      service.onBuildsChanged((builds) => {
        statusBar.update(builds);
        notifier.notify(builds, currentBranch);
      });
    }

    // Listen to branch changes on ALL workspace repos, not just the first
    for (const repo of folderRepoMap.values()) {
      context.subscriptions.push(
        repo.state.onDidChange(() => {
          // Update branch from whichever repo changed — active editor logic below
          // will correct this if the user is in a different folder
          updateCurrentBranch(folderRepoMap);
        })
      );
    }

    // Track the active editor to determine which folder's branch to use
    function updateCurrentBranch(repoMap: Map<string, GitRepository>): void {
      const activeUri = vscode.window.activeTextEditor?.document.uri;
      if (activeUri) {
        // Find the workspace folder containing the active file
        const folder = vscode.workspace.getWorkspaceFolder(activeUri);
        if (folder) {
          const repo = repoMap.get(folder.uri.toString());
          if (repo?.state.HEAD?.name) {
            const newBranch = repo.state.HEAD.name;
            if (newBranch !== currentBranch) {
              currentBranch = newBranch;
              log.info(`Current branch (from active editor): ${currentBranch}`);
              currentBranchTree?.setBranch(currentBranch);
            }
            return;
          }
        }
      }
      // Fallback: use the first repo's branch
      const firstRepo = repoMap.values().next().value;
      const fallback = firstRepo?.state.HEAD?.name;
      if (fallback && fallback !== currentBranch) {
        currentBranch = fallback;
        currentBranchTree?.setBranch(currentBranch);
      }
    }

    // Also update branch when the user switches editor tabs
    context.subscriptions.push(
      vscode.window.onDidChangeActiveTextEditor(() => {
        updateCurrentBranch(folderRepoMap);
      })
    );

    // Re-register change listeners on new services and refresh tree views
    pipelinesTree.updateServices(services);
    currentBranchTree.updateServices(services);

    // Set initial branch from active editor or first repo
    updateCurrentBranch(folderRepoMap);

    const failedOrgs: string[] = [];
    for (const [key, { service }] of services.entries()) {
      try {
        await service.getPipelines();
      } catch (e) {
        log.error(`Setup failed for ${key}:`, e instanceof Error ? e.message : String(e));
        failedOrgs.push(key);
      }
    }

    // Remove failed orgs but keep working ones
    for (const key of failedOrgs) {
      const entry = services.get(key);
      entry?.service.dispose();
      services.delete(key);
    }

    const account = auth.getAccountLabel() ?? "unknown";
    if (failedOrgs.length > 0 && services.size > 0) {
      vscode.window.showWarningMessage(
        `Azure Pipelines: could not connect to ${failedOrgs.join(", ")} as ${account}.`,
        "Try Different Account", "Select Organization"
      ).then((action) => {
        if (action === "Try Different Account") {
          vscode.commands.executeCommand("azdo-pipelines.sign-in");
        } else if (action === "Select Organization") {
          vscode.commands.executeCommand("azdo-pipelines.select-org");
        }
      });
    } else if (failedOrgs.length > 0 && services.size === 0) {
      vscode.window.showErrorMessage(
        `Azure Pipelines: could not connect as ${account}. This account may not have access to ${failedOrgs.join(", ")}.`,
        "Try Different Account", "Select Organization"
      ).then((action) => {
        if (action === "Try Different Account") {
          vscode.commands.executeCommand("azdo-pipelines.sign-in");
        } else if (action === "Select Organization") {
          vscode.commands.executeCommand("azdo-pipelines.select-org");
        }
      });
      return;
    }

    initializingOrFailed = false; // Success — allow future operations
    log.info(`Initialization complete: ${services.size} org(s) connected, starting polling`);
    // Ensure views are visible
    await vscode.commands.executeCommand("setContext", "azdo-pipelines.signed-in", true);
    await vscode.commands.executeCommand("setContext", "azdo-pipelines.has-repos", true);
    // Force a tree refresh in case data was loaded during init
    pipelinesTree.refresh();
    currentBranchTree.refresh();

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
  const getRawLog = (uri: string): string | undefined => rawLogCache.get(uri);
  context.subscriptions.push(
    vscode.languages.registerFoldingRangeProvider(logSelector, new LogFoldingProvider(getRawLog))
  );
  context.subscriptions.push(
    vscode.languages.registerDocumentSymbolProvider(logSelector, new LogSymbolProvider(getRawLog))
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
    vscode.commands.registerCommand("azdo-pipelines.select-org", async () => {
      await clearOrgSelection();
      await initializeServices(true);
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
        let url: string | undefined;
        if (node.build) {
          url = node.build._links.web.href;
        } else if (node.pipeline && node.org && node.project) {
          url = `https://dev.azure.com/${encodeURIComponent(node.org)}/${encodeURIComponent(node.project)}/_build?definitionId=${node.pipeline.id}`;
        }
        if (url && (url.startsWith("https://dev.azure.com/") || /^https:\/\/[^.]+\.visualstudio\.com\//.test(url))) {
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
          rawLogCacheSet(uri.toString(), rawLog);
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

      if (branch && !/^[a-zA-Z0-9._\-/]+$/.test(branch)) {
        vscode.window.showErrorMessage("Invalid branch name. Use only letters, numbers, dots, dashes, underscores, and slashes.");
        return;
      }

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

  // Listen for git repos that load after activation (multi-folder workspaces)
  const gitExtension = vscode.extensions.getExtension<GitExtensionApi>("vscode.git");
  if (gitExtension?.isActive) {
    const git = gitExtension.exports.getAPI(1);
    context.subscriptions.push(
      git.onDidOpenRepository(() => {
        // A new repo was opened — re-detect and reinitialize if we're signed in
        if (auth.isSignedIn() && services.size === 0) {
          log.info("New git repository detected, re-initializing services...");
          initializeServices();
        }
      })
    );
  }

  const session = await auth.getSession();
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
