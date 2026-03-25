# Azure DevOps Pipelines Enhanced — VS Code Extension Design

## Overview

A VS Code extension that brings real-time Azure DevOps pipeline visibility into the IDE, inspired by [vscode-github-actions-enhanced](https://github.com/JustinGrote/vscode-github-actions-enhanced) by Justin Grote. The extension provides live pipeline run status, expandable stage/job/task hierarchy, and in-editor log viewing — all with zero configuration.

## Goals

- **Real-time pipeline visibility** in the VS Code sidebar without leaving the IDE
- **Zero-config setup** — derive Azure DevOps org/project from git remote URLs
- **Current branch awareness** — filter pipeline runs to the checked-out branch
- **In-editor log viewing** with ANSI color support and collapsible sections

## Non-Goals (v1)

- Classic (GUI-based) pipeline support — YAML pipelines only
- Azure Pipelines YAML language server / intellisense
- Secrets / variable group management from the tree
- Azure DevOps Server (on-premises) support

## User Experience

### Activity Bar & Tree Views

A new "Azure Pipelines" icon appears in the VS Code Activity Bar. The panel contains two tree views:

**1. Pipelines View** — Lists all YAML pipelines in the project, each expandable to show recent runs:

```
AZURE PIPELINES
├── 📁 my-app-ci
│   ├── ✅ #421 — Fix login bug (main, 2m ago)
│   ├── 🔄 #420 — Add user profile page (feature/profile, running...)
│   │   ├── 📋 Build
│   │   │   ├── ✅ Restore packages
│   │   │   ├── ✅ Build solution
│   │   │   └── 🔄 Run tests (running...)
│   │   └── 📋 Deploy to staging
│   │       └── ⏳ Deploy (pending)
│   └── ❌ #419 — Update dependencies (main, 1h ago)
├── 📁 infrastructure-cd
│   └── ...
```

**2. Current Branch View** — Same structure, filtered to only show runs triggered from the currently checked-out git branch. Auto-refreshes when the user switches branches. Note: the Builds API `branchName` filter requires the full ref path (e.g., `refs/heads/main`), so the extension prepends `refs/heads/` to the short branch name from the Git extension.

### Tree Node Details

Each level of the hierarchy shows:

- **Pipeline node**: Pipeline name, number of recent runs
- **Run node**: Run number, commit message (truncated), source branch, relative time, status icon
- **Stage node**: Stage name, status icon, duration (if completed)
- **Job node**: Job name, status icon, duration (if completed)
- **Task node**: Task display name, status icon, duration (if completed)

Status icons:
- ✅ Succeeded
- ❌ Failed
- 🔄 In progress (spinning/animated if VS Code supports it, otherwise static)
- ⏳ Pending / Queued
- ⚠️ Partially succeeded
- 🚫 Cancelled
- ⏭️ Skipped

### Log Viewing

Clicking a task (step) node opens its log in a VS Code editor tab as a virtual document. Features:

- **ANSI color rendering** — colored output via text editor decorations
- **Collapsible sections** — `##[group]`/`##[endgroup]` markers become folding ranges
- **Breadcrumb navigation** — task/step names appear in the document symbol outline
- **Read-only** — logs are virtual documents, not files on disk

### Context Menu Actions

**On a run node (right-click):**
- "Open in Browser" — opens the run in the Azure DevOps web portal
- "Cancel Run" — cancels an in-progress run (v1 nice-to-have)
- "Re-run" — queues a new run of the same pipeline with same parameters (v1 nice-to-have)

**On a pipeline node (right-click):**
- "Trigger Run" — queues a new run with default parameters (v1 nice-to-have)
- "Open in Browser" — opens the pipeline definition in the web portal

### Authentication

Uses VS Code's built-in Microsoft authentication provider. On first activation:
1. Extension checks for an existing Microsoft auth session
2. If none exists, shows a "Sign in to Azure DevOps" notification
3. User clicks → standard Microsoft OAuth flow in browser
4. Token is cached by VS Code's auth system — no PAT needed

### Zero-Config Repository Detection

On activation, the extension:
1. Reads git remotes from all workspace folders via the VS Code Git extension API
2. Parses remote URLs to extract org and project:
   - `https://dev.azure.com/{org}/{project}/_git/{repo}`
   - `https://{user}@dev.azure.com/{org}/{project}/_git/{repo}` (PAT-authenticated clones)
   - `https://{org}.visualstudio.com/{project}/_git/{repo}`
   - `git@ssh.dev.azure.com:v3/{org}/{project}/{repo}`
3. Groups workspace folders by org/project
4. Shows pipelines from all detected projects (multi-repo workspace support)

If no Azure DevOps remote is detected, shows a welcome view with setup instructions.

### Real-Time Updates

- **Active runs**: Poll every 2 seconds using ETag conditional requests (304 Not Modified = no bandwidth cost)
- **Idle state**: Poll every 30 seconds for new runs
- **Branch changes**: Git extension `onDidChange` event triggers immediate refresh of current branch view
- **Completed runs**: Stop polling once a run reaches a terminal state
- **Node stability**: Tree nodes are cached by identity key (org/project/pipelineId/runId/recordId) and updated in-place to preserve tree expansion state

## Architecture

### Tech Stack

- **Language**: TypeScript
- **Bundler**: esbuild
- **API client**: Native `fetch` with ETag caching wrapper
- **VS Code APIs**: TreeDataProvider, TextDocumentContentProvider, FoldingRangeProvider, DocumentSymbolProvider, authentication, Git extension API
- **No external data layer libraries** — simple in-memory cache with event emitters

### Project Structure

```
src/
├── extension.ts                    # Entry point: auth, git, register views/commands/providers
├── api/
│   ├── azdo-client.ts              # AzDO REST API wrapper with ETag conditional request support
│   └── types.ts                    # API response type definitions
├── auth/
│   └── auth.ts                     # Microsoft auth provider integration
├── git/
│   └── repository.ts              # Parse git remotes → AzDO context, track branch changes
├── model/
│   └── types.ts                    # Domain types: Pipeline, PipelineRun, Stage, Job, Task
├── treeViews/
│   ├── pipelinesTreeDataProvider.ts     # All pipelines tree view
│   ├── currentBranchTreeDataProvider.ts # Current branch filtered tree view
│   ├── nodes.ts                    # Tree node type definitions and factory
│   └── nodeCache.ts               # Node identity cache for expansion stability
├── logs/
│   ├── logContentProvider.ts       # TextDocumentContentProvider for virtual log docs
│   ├── logParser.ts                # ANSI escape code parser
│   ├── foldingProvider.ts          # Log section folding ranges
│   ├── symbolProvider.ts           # Step names for outline/breadcrumbs
│   └── decorationProvider.ts       # ANSI color text decorations
└── services/
    └── pipelineService.ts          # Central data service: fetch, cache, poll, emit changes
```

### Azure DevOps REST API Integration

| Feature | Endpoint | Method |
|---|---|---|
| List pipelines | `{org}/{project}/_apis/pipelines?api-version=7.1` | GET |
| List builds/runs | `{org}/{project}/_apis/build/builds?definitions={id}&repositoryId={repo}&repositoryType=TfsGit&api-version=7.1` | GET |
| Run timeline (stages/jobs/tasks) | `{org}/{project}/_apis/build/builds/{buildId}/timeline?api-version=7.1` | GET (returns flat `records[]` array; reassemble tree via `type` and `parentId` fields) |
| Task logs | `{org}/{project}/_apis/build/builds/{buildId}/logs/{logId}?api-version=7.1` | GET |
| Queue new run | `{org}/{project}/_apis/pipelines/{pipelineId}/runs?api-version=7.1` | POST |
| Cancel run | `{org}/{project}/_apis/build/builds/{buildId}?api-version=7.1` | PATCH |
| Open in browser | `https://dev.azure.com/{org}/{project}/_build/results?buildId={id}` | — |

All API calls go through a central client that:
- Prepends `https://dev.azure.com/` base URL
- Attaches Bearer token from the Microsoft auth session
- Sends `If-None-Match` headers with cached ETags
- Returns `undefined` on 304 responses (no change)
- Handles pagination for large result sets

### Authentication Details

- **Provider**: `vscode.authentication.getSession("microsoft", scopes)`
- **Scopes**: `["499b84ac-1321-427f-aa17-267ca6975798/.default"]` (Azure DevOps resource). This covers read operations (`vso.build`). Write operations (cancel, trigger, re-run) require `vso.build_execute` — when implementing nice-to-have write features, the extension should request an elevated-scope session on first write attempt.
- **Session lifecycle**: Managed entirely by VS Code — no custom token storage
- **Context flags**: `azdo-pipelines.signed-in` / `azdo-pipelines.needs-sign-in` control view visibility

### Polling Strategy

```
PipelineService
├── RunsPoller (per org/project)
│   ├── Idle: poll every 30s for new runs
│   ├── Active: poll every 2s when any run is in-progress
│   └── ETag cache: skip processing on 304
└── TimelinePoller (per active run)
    ├── Poll every 2s while run is in-progress
    ├── Stop when run reaches terminal state
    ├── ETag cache: skip processing on 304
    └── Fallback: use Timeline `changeId` field for change detection if ETag is not returned
```

Change detection flow:
1. Poller fetches data → compares with cache → emits change events
2. PipelineService updates in-memory model
3. TreeDataProvider listens to change events → calls `refresh()` on affected nodes
4. Node cache ensures tree item identity is preserved (no collapse on refresh)

### package.json Contributions

**Views Container:**
```json
{
  "id": "azdo-pipelines",
  "title": "Azure Pipelines",
  "icon": "resources/azure-pipelines.svg"
}
```

**Views:**
- `azdo-pipelines.pipelines` — "Pipelines" (main view)
- `azdo-pipelines.current-branch` — "Current Branch"
- `azdo-pipelines.welcome` — shown when not signed in or no AzDO repos detected

**Commands:**
- `azdo-pipelines.sign-in` — Sign in to Azure DevOps
- `azdo-pipelines.refresh` — Refresh pipeline data
- `azdo-pipelines.open-in-browser` — Open run/pipeline in AzDO web portal
- `azdo-pipelines.open-log` — Open task log in editor
- `azdo-pipelines.cancel-run` — Cancel an in-progress run (nice-to-have)
- `azdo-pipelines.trigger-run` — Queue a new pipeline run (nice-to-have)
- `azdo-pipelines.rerun` — Re-run a completed run (nice-to-have)

**Activation Events:**
- `onView:azdo-pipelines.pipelines`
- `onView:azdo-pipelines.current-branch`
- `workspaceContains:**/azure-pipelines.yml`
- `workspaceContains:**/.azuredevops/*.yml`

### Git Remote URL Parsing

Supported URL formats:
- `https://dev.azure.com/{org}/{project}/_git/{repo}`
- `https://{user}@dev.azure.com/{org}/{project}/_git/{repo}` (PAT-authenticated clones)
- `https://{org}.visualstudio.com/{project}/_git/{repo}`
- `git@ssh.dev.azure.com:v3/{org}/{project}/{repo}`

The parser extracts `{ org, project, repo }` from each workspace folder's git remotes. Multiple workspace folders may map to different org/project combinations — all are tracked independently.

### Error Handling

- **No auth session**: Show welcome view with sign-in button
- **No git remotes**: Show welcome view with setup instructions
- **No AzDO remotes**: Show message "No Azure DevOps repositories detected in this workspace"
- **API errors (401)**: Prompt re-authentication
- **API errors (403/404)**: Show inline error on the affected tree node
- **Network errors**: Show retry button, continue polling with backoff
- **Rate limiting**: Back off polling interval, show status bar warning

## Scope Summary

### v1 Must-Haves
- [x] Microsoft auth integration (zero-config, no PAT)
- [x] Git remote parsing for org/project detection
- [x] Multi-workspace folder support
- [x] Pipelines tree view with run history
- [x] Current branch filtered view
- [x] Stage → Job → Task hierarchy with live status
- [x] Real-time polling with ETag conditional requests
- [x] Log viewing with ANSI colors, folding, and symbols
- [x] Open in browser action
- [x] Stable tree expansion on refresh

### v1 Nice-to-Haves
- [ ] Trigger pipeline run
- [ ] Cancel in-progress run
- [ ] Re-run completed run
