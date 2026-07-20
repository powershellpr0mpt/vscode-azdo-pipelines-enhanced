# Changelog

All notable changes to the Azure DevOps Pipelines Enhanced extension will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.1] - 2026-07-20

### Fixed

- **Sign-in now always shows the account picker.** Previously VS Code could silently reuse an existing Microsoft session, so an account without access to the organization got "stuck" with repeated `401 Unauthorized` (`TF400813`) errors and no prompt. Sign-in now uses `forceNewSession` to reliably surface the account picker.
- **Log colors, collapsible groups, and breadcrumbs now work on real logs.** Azure DevOps stores logs with an ISO-8601 timestamp on every line and `##[...]` command markers (not ANSI escape codes), so the previous `^##[...]`-anchored matching never fired. Logs now color-code `##[section]`/`##[command]`/`##[warning]`/`##[error]`/`##[debug]` markers, fold `##[group]`/`##[endgroup]` blocks, and expose group headers in the breadcrumb — with the markers stripped from the displayed text. Also fixed marker detection and decoration alignment for Windows (CRLF) log line endings, which had prevented any marker coloring or folding from appearing.

### Added

- **"Sign Out of Azure DevOps" command** to disconnect the current account, stop polling, and reset the views — the next sign-in lets you choose a different account.
- Unit tests for the authentication service covering the forced account picker, sign-out, and token acquisition.
- Empty-state message in the Current Branch view explaining that it only lists runs triggered from the checked-out branch.

## [1.0.0] - 2026-04-10

### Features

- **Pipeline tree view** showing all YAML pipelines with expandable run history (stages, jobs, tasks)
- **Current branch view** filtering runs to the active editor's branch, following folder switches in multi-folder workspaces
- **Status bar indicator** with always-visible pipeline status (spinning for running, green/red/yellow for results)
- **Desktop notifications** when builds on the current branch complete, with "Open in Browser" action
- **Trigger, cancel, and re-run** pipeline actions via context menus and inline buttons
- **Log viewing** with ANSI color support, collapsible sections, and breadcrumb navigation
- **Multi-remote support** detecting all Azure DevOps remotes with an organization picker
- **Organization selection persistence** per workspace (remembered across sessions)
- **"Select Organization" command** to re-open the org picker anytime via the command palette
- **Multi-account support** with "Try Different Account" button for switching between Microsoft accounts
- **Zero-config setup** auto-detecting Azure DevOps org/project from git remote URLs
- **Live polling** with 15s build refresh and 5s timeline refresh for in-progress builds
- **Rate limit awareness** with proactive throttling, `Retry-After` support, and automatic backoff
- **Output channel logging** for diagnostics (Terminal > Output > "Azure Pipelines")
- **Auto version bumping** in CI based on conventional commit messages
- **GitHub Releases** with .vsix artifacts attached to each release

### Security

- URL validation before opening external links (only `dev.azure.com` and `*.visualstudio.com`)
- Codicon sanitization of untrusted API text in status bar and notifications
- Error body truncation (500 chars) in logs and error objects
- 30-second request timeouts on all API calls
- Cache eviction on all caches (ETag: 200, timeline: 50, builds: 100, logs: 20, decorations: 100, notifications: 100)
- Branch name validation with regex allowlist
- parseInt validation with isFinite check in log URI decoding
- Auto re-authentication on 401 responses
- CI pipeline skip guard using actor identity check
