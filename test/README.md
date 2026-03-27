# Test Suite Documentation

This document describes every test file in the `test/` directory, explains what is being tested, and explains *why* each scenario is important for the correctness and reliability of the **Azure DevOps Pipelines Enhanced** VS Code extension.

---

## Table of Contents

1. [test/api/azdo-client.test.ts](#testapiazdo-clienttestts)
2. [test/git/repository.test.ts](#testgitrepositorytestts)
3. [test/logs/logParser.test.ts](#testlogslogparsertestts)
4. [test/logs/logContentProvider.test.ts](#testlogslogcontentprovidertestts)
5. [test/model/types.test.ts](#testmodeltypestestts)
6. [test/services/pipelineService.test.ts](#testservicespipelineservicetestts)
7. [test/treeViews/nodes.test.ts](#testtreeviewsnodestestts)
8. [test/treeViews/nodeCache.test.ts](#testtreeviewsnodecachetestts)

---

## test/api/azdo-client.test.ts

**Source module:** `src/api/azdo-client.ts`

`AzdoClient` is the HTTP layer that communicates with the Azure DevOps REST API. Every network call in the extension flows through this class, so correctness here is critical.

### What is tested

| Test | Why |
|------|-----|
| `get()` — prepends base URL and attaches `Authorization` header | Ensures every request reaches the correct org endpoint and carries a valid Bearer token; without this the API rejects all calls. |
| `get()` — returns `undefined` on HTTP 304 | The client uses ETags for conditional requests. A 304 means the server data is unchanged; returning `undefined` signals callers to use their local cache and avoids redundant re-rendering. |
| `get()` — sends `If-None-Match` header when an ETag is cached | Verifies the conditional-request optimisation is wired up correctly. Without `If-None-Match`, every poll fetches the full payload and wastes bandwidth. |
| `get()` — throws `AzdoApiError` on non-2xx responses | All callers must surface authentication, authorisation, and server errors to the user. Swallowing HTTP errors silently would hide failures. |
| `get()` — returns `undefined` and marks throttle on HTTP 429 | Azure DevOps rate-limits heavy clients. Returning `undefined` (instead of throwing) lets the polling loop back off gracefully while still draining the call stack. |
| `post()` — sends POST with JSON body and `Authorization` header | `triggerRun` uses `post()`. Verifying the method, headers, and serialised body prevents malformed requests to the pipeline-runs endpoint. |
| `post()` — throws on non-ok POST response | Trigger failures (e.g., permission denied) must surface as errors, not silent no-ops. |
| `patch()` — sends PATCH with JSON body and `Authorization` header | `cancelRun` and `retryRun` use `patch()`. Same reasoning as `post()`. |
| `patch()` — throws on non-ok PATCH response | Cancel/retry failures must be communicated to callers. |
| `getText()` — returns plain text with `Accept: text/plain` | Log content is fetched as raw text. The `Accept` header tells the API to return plain text instead of JSON. |
| `getText()` — returns `undefined` on 304 | Mirrors the `get()` behaviour; allows log-content caching at the caller level. |
| `getText()` — throws on non-ok response | Surfaces missing-log and permission errors. |
| `isThrottled()` — false when no signals received | Baseline: a freshly created client must not appear throttled. |
| `isThrottled()` — true after a 429 response | Confirms the 429 handler sets the back-off sentinel so the polling loop skips subsequent requests during the cooldown window. |
| `isThrottled()` — true when `Retry-After` header is present | Azure DevOps can send `Retry-After` on 200-level responses. Honouring it prevents the client from continuing to hammer the API. |
| `isThrottled()` — true when `X-RateLimit-Remaining` drops below 10 | Proactive throttle: the client slows down before hitting the hard rate limit, reducing the chance of a 429 in the first place. |
| `isThrottled()` — false when `X-RateLimit-Remaining` is exactly 10 | Boundary-value test confirming the threshold is `< 10`, not `<= 10`. |

---

## test/git/repository.test.ts

**Source module:** `src/git/repository.ts`

`parseAzdoRemoteUrl` converts a Git remote URL into an `{ org, project, repo }` context object that all other services use to build API paths. An incorrect parse silently points every API call at the wrong organisation or project.

### What is tested

| Test | Why |
|------|-----|
| `https://dev.azure.com/org/project/_git/repo` | Standard modern Azure DevOps HTTPS remote format. |
| `https://user@dev.azure.com/…` (PAT clone URL) | Common when a PAT is embedded in the URL for authentication. The `user@` prefix must be stripped. |
| `https://org.visualstudio.com/project/_git/repo` | Legacy Visual Studio Team Services format still used by many older repositories. |
| `git@ssh.dev.azure.com:v3/org/project/repo` | SSH remote format. Developers who prefer SSH key authentication use this. |
| Non-Azure DevOps URLs (GitHub etc.) | Must return `undefined` so the extension ignores unrelated remotes and doesn't attempt API calls against GitHub. |
| Malformed Azure DevOps URLs | Partially-formed URLs (e.g., missing project segment) must not produce a broken context object. |
| Trailing `.git` suffix | Some tools append `.git`; the suffix must be stripped to avoid `404` errors when fetching repo metadata. |
| URL-encoded names (`my%20org`) | Organisation and project names with spaces are percent-encoded in HTTPS remote URLs. They must be decoded so the display names and API paths are correct. |

---

## test/logs/logParser.test.ts

**Source module:** `src/logs/logParser.ts`

`parseAnsiLog` converts raw log text (which may contain ANSI colour escape codes and Azure Pipelines group markers) into a structured array of `LogLine` objects. The decoration provider and folding provider depend on correct parsing.

### What is tested

| Test | Why |
|------|-----|
| Plain text lines | Baseline: text with no escape codes must be returned as-is with a `undefined` style. |
| ANSI foreground colour codes (`\x1b[32m`) | Coloured output (green for success, red for errors) is common in pipeline logs. Wrong parsing leaves text un-coloured. |
| Bold ANSI codes (`\x1b[1;31m`) | Bold red is used for error headings. The `bold` flag must be set in the style object. |
| Group markers (`##[group]` / `##[endgroup]`) | Azure Pipelines emits these to delimit collapsible log sections. The folding and symbol providers rely on `groupStart`/`groupEnd` flags being set. |
| Empty string input | `parseAnsiLog("")` must return an empty array, not throw. |
| Lines containing only ANSI reset codes | A line with only `\x1b[0m` has no visible text; the span list should be empty rather than containing a zero-length span. |
| 8-bit (256-colour) escape codes (`\x1b[38;5;214m`) | Some tools emit 256-colour codes. `foreground256` must be populated so the decoration provider can map it to a hex colour. |

---

## test/logs/logContentProvider.test.ts

**Source module:** `src/logs/logContentProvider.ts`

`encodeLogUri` and `decodeLogUri` form the serialisation layer for the custom `azdo-pipeline-log://` URI scheme used to open log documents in VS Code editors. A mismatch between encode and decode silently shows the wrong log or throws a parse error.

> **Note:** The `vscode` module is not available in the test environment (it is provided by the VS Code extension host at runtime). These tests use a minimal `vi.mock('vscode')` stub that reproduces only the path-extraction behaviour of `vscode.Uri`.

### What is tested

| Test | Why |
|------|-----|
| `LOG_URI_SCHEME` equals `'azdo-pipeline-log'` | Sanity check that the constant matches what is registered in `extension.ts`; a mismatch means no documents are ever opened. |
| `encodeLogUri` — simple names produce correct path | Verifies the basic structure `/org/project/buildId/logId`. |
| `encodeLogUri` — names with spaces are URL-encoded | Spaces in org/project names must be percent-encoded or the URI is invalid. |
| `encodeLogUri` — names with slashes are URL-encoded | Slashes would split the path incorrectly if not encoded. |
| `decodeLogUri` — extracts all four fields from a simple path | Core decode logic must map path segments back to typed fields. |
| `decodeLogUri` — URL-decodes org and project | Percent-encoded segments must be decoded so display names and API calls receive the real strings. |
| Round-trip (plain names) | `decodeLogUri(encodeLogUri(…))` must return the original values. Ensures encode and decode are inverse operations. |
| Round-trip (names with spaces) | Round-trip must work even when percent-encoding is involved. |

---

## test/model/types.test.ts

**Source module:** `src/model/types.ts`

`buildTimelineTree` converts a flat list of `AzdoTimelineRecord` objects (as returned by the Azure DevOps timeline API) into a depth-first `Stage → Job → Task` hierarchy. The tree is consumed directly by the tree-view providers and determines what the user sees in the sidebar.

### What is tested

| Test | Why |
|------|-----|
| Stage → Job → Task hierarchy | Validates the complete three-level nesting that most pipelines use. |
| Sorting children by `order` field | Azure DevOps returns timeline records in creation order, not execution order. Incorrect sorting shows jobs/tasks out of sequence. |
| Filtering out `Checkpoint` type records | Checkpoint records are Azure DevOps internal artefacts (approval gates). They must be hidden from the UI to avoid confusing entries. |
| Single-stage pipelines (`__default` stage) | Pipelines without explicit `stages:` use an implicit `__default` stage. The provider collapses this to show jobs directly; the tree must still be built correctly. |

---

## test/services/pipelineService.test.ts

**Source module:** `src/services/pipelineService.ts`

`PipelineService` is the central domain service. It orchestrates all Azure DevOps API calls, maintains in-memory caches, and fires change events that refresh the tree views. Defects here affect every feature visible to the user.

### What is tested

| Test | Why |
|------|-----|
| `getPipelines()` — fetches pipeline list | End-to-end path from mock client to returned `AzdoPipelineRef[]`. |
| `getBuilds()` — fetches builds for a definition | Validates the query path includes `definitions=<id>`. |
| `getBuilds()` — includes `branchName` filter when provided | The Current-Branch view passes a branch ref; wrong or missing encoding silently returns all-branch builds. |
| `getPipelines()` — returns cached data on 304 | The client signals 304 by returning `undefined`. The service must serve stale cache rather than returning an empty array. |
| `getTimeline()` — builds tree from records | Delegates to `buildTimelineTree`; confirms the service wraps the result correctly. |
| `getTimeline()` — returns same tree reference on unchanged `changeId` | When `changeId` hasn't changed the service must not rebuild the tree or emit a spurious change event (which would re-render the entire tree). |
| `onDidChange` — fires when data changes | Tree-view providers subscribe to this event to trigger UI refresh. If it never fires, the sidebar never updates. |
| `resolveRepositoryId()` — fetches and caches repo GUID | The GUID is used to filter builds by repository; without it, builds from other repos in the same project bleed into the view. The value must be cached to avoid an extra API call on every poll cycle. |
| `resolveRepositoryId()` — returns `undefined` and does not throw on API failure | Failing to resolve the ID is non-fatal; builds are shown unfiltered. Throwing would crash the activation path. |
| `getBuilds()` — includes `repositoryId` after `resolveRepositoryId` | Confirms the resolved GUID is appended to the builds query path. |
| `getLogContent()` — calls `getText` with the correct path | Verifies the log URL template `builds/{buildId}/logs/{logId}` is constructed properly. |
| `getLogContent()` — propagates `undefined` from `getText` | If `getText` returns `undefined` (304), the caller should receive `undefined`, not crash. |
| `triggerRun()` — posts to the correct endpoint with branch ref | Validates the `resources.repositories.self.refName` body shape that the Azure Pipelines API requires. |
| `triggerRun()` — posts empty body when no branch given | Without a branch the API uses the pipeline's default branch; the body must be `{}`, not `undefined`. |
| `triggerRun()` — emits change event | The tree must refresh immediately after a run is triggered so the new build appears. |
| `cancelRun()` — patches with `status: "cancelling"` and emits change | Azure DevOps cancels a build by PATCHing its status. Verifies the payload and that the UI refreshes. |
| `retryRun()` — patches with `retry=true` in URL and emits change | The retry endpoint uses a query parameter, not a body field. Verifies the URL template and the refresh event. |

---

## test/treeViews/nodes.test.ts

**Source module:** `src/treeViews/nodes.ts`

The `createPipelineNode`, `createRunNode`, and `createTimelineNode` factory functions produce `TreeNode` plain objects consumed by both tree-view providers. Icon, label, context value, and command must all be correct for the VS Code UI to display and act on items properly.

### What is tested

#### `createPipelineNode`

| Test | Why |
|------|-----|
| Label, contextValue, collapsibleState | Context value `"pipeline"` drives the `when` clause of inline actions (trigger, open-in-browser). |

#### `createRunNode` — icon mapping

| Test | Why |
|------|-----|
| `completed/succeeded` → `"pass"` | Green check for successful runs. |
| `completed/failed` → `"error"` | Red cross for failed runs. |
| `completed/partiallySucceeded` → `"warning"` | Yellow warning for partially-successful runs. |
| `completed/canceled` → `"circle-slash"` | Slash circle for canceled runs. |
| `completed/<unknown>` → `"question"` | Defensive fallback for unknown result values. |
| `inProgress` → `"loading~spin"` | Animated spinner for in-progress runs. |
| `cancelling` → `"loading~spin"` | A run being cancelled is still "moving"; spinner is appropriate. |
| `notStarted` → `"watch"` | Clock for queued runs. |
| `postponed` → `"watch"` | Postponed runs are also waiting. |

#### `createRunNode` — label / description

| Test | Why |
|------|-----|
| Branch stripped of `refs/heads/` prefix | Showing the full ref string wastes space in the sidebar. |
| Commit message included when `ci.message` is set | Gives users at-a-glance context for what the run built. |
| Commit message omitted when `ci.message` is absent | Manual or scheduled triggers have no commit message; the description must not contain an empty parenthetical. |
| `inProgress` → `"expanded"`, `completed` → `"collapsed"` | Active runs should auto-expand so users can see live timeline progress. |

#### `createTimelineNode` — context values

| Test | Why |
|------|-----|
| `Stage` → `"stage"` | Correct contextValue controls which context-menu items appear. |
| `Job` → `"job"` | |
| `Phase` → `"job"` | `Phase` is an older alias for `Job` in the API; both must map to `"job"`. |
| Unknown type → `"timeline"` | Defensive fallback to prevent missing contextValue errors. |

#### `createTimelineNode` — log command

| Test | Why |
|------|-----|
| Task with log → command `"azdo-pipelines.open-log"` with correct arguments | The command is what opens the log document in the editor; wrong arguments fetch the wrong log. |
| Task without log → no command | Tasks without a log ID have nothing to open; adding a command would trigger an error. |

#### `createTimelineNode` — collapsible state

| Test | Why |
|------|-----|
| Node with children → `"collapsed"` | Stages and jobs have child items; they must be expandable. |
| Node without children → `"none"` | Leaf tasks are not expandable; showing a collapse arrow would confuse users. |

#### `createTimelineNode` — duration description

| Test | Why |
|------|-----|
| 90 seconds → `"1m 30s"` | Confirms the minute/second formatting in `formatDuration`. |
| Missing timing → `undefined` description | Not all records have start/finish times; `undefined` description means VS Code shows no description text. |

#### `createTimelineNode` — icon states

| Test | Why |
|------|-----|
| `inProgress` → `"loading~spin"` | Active stages/jobs show animated spinner. |
| `pending` → `"watch"` | Not yet started. |
| `completed/succeeded` → `"pass"` | Success. |
| `completed/failed` → `"error"` | Failure. |
| `completed/succeededWithIssues` → `"warning"` | Partial success. |
| `completed/canceled` → `"circle-slash"` | Canceled. |
| `completed/abandoned` → `"circle-slash"` | Abandoned is effectively canceled. |
| `completed/skipped` → `"debug-step-over"` | Skipped steps use the step-over icon. |

---

## test/treeViews/nodeCache.test.ts

**Source module:** `src/treeViews/nodeCache.ts`

`NodeCache` is a stable-identity store: once a `TreeNode` object is created for a given ID, the same JavaScript object reference is returned on every subsequent call. This is required by VS Code's tree-view API — if the provider returns a new object reference for an existing node, the framework assumes the item was replaced and collapses any expanded children.

### What is tested

| Test | Why |
|------|-----|
| `getOrCreate` — returns the node on first call | Baseline: the node is inserted and returned. |
| `getOrCreate` — returns the same object reference on second call | Core contract: same ID must yield the same object. |
| `getOrCreate` — updates properties in-place on second call | Properties like icon, description, and label may change between polls; they must be updated without replacing the object. |
| `getOrCreate` — handles multiple nodes with distinct IDs | Ensures per-ID isolation; updating one node must not affect another. |
| `clear` — next `getOrCreate` call creates a fresh entry | After a full refresh the cache is cleared; the next call must create a new object rather than returning the old stale one. |
| `clear` — allows re-populating the cache | Confirms the cache is fully usable after being cleared. |
