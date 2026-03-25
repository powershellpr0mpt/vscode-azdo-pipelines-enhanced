# Azure DevOps Pipelines Enhanced — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a VS Code extension that shows real-time Azure DevOps pipeline status in the IDE sidebar with expandable stage/job/task hierarchy and in-editor log viewing.

**Architecture:** TreeDataProvider-based sidebar with two views (all pipelines, current branch). Central PipelineService polls the AzDO REST API with ETag conditional requests, caches data in memory, and emits change events that drive tree refreshes. Log viewing uses TextDocumentContentProvider with ANSI color decorations.

**Tech Stack:** TypeScript, esbuild, VS Code Extension API, native fetch, Vitest for testing

**Spec:** `docs/superpowers/specs/2026-03-24-azdo-pipelines-extension-design.md`

---

## File Structure

```
vscode-azdo-pipelines-enhanced/
├── src/
│   ├── extension.ts                          # Entry point
│   ├── api/
│   │   ├── azdo-client.ts                    # REST client with ETag support
│   │   └── types.ts                          # AzDO API response types
│   ├── auth/
│   │   └── auth.ts                           # Microsoft auth session management
│   ├── git/
│   │   └── repository.ts                     # Remote URL parser + branch tracking
│   ├── model/
│   │   └── types.ts                          # Domain types (Pipeline, Run, Stage, Job, Task)
│   ├── treeViews/
│   │   ├── nodes.ts                          # TreeItem node types and factories
│   │   ├── nodeCache.ts                      # Identity-preserving node cache
│   │   ├── pipelinesTreeDataProvider.ts      # All pipelines tree
│   │   └── currentBranchTreeDataProvider.ts  # Current branch filtered tree
│   ├── logs/
│   │   ├── logContentProvider.ts             # Virtual document provider for logs
│   │   ├── logParser.ts                      # ANSI escape code parser
│   │   ├── foldingProvider.ts                # Log section folding
│   │   ├── symbolProvider.ts                 # Step names in outline/breadcrumbs
│   │   └── decorationProvider.ts             # ANSI color decorations
│   └── services/
│       └── pipelineService.ts                # Central data service with polling
├── test/
│   ├── git/
│   │   └── repository.test.ts
│   ├── api/
│   │   └── azdo-client.test.ts
│   ├── model/
│   │   └── types.test.ts
│   ├── logs/
│   │   └── logParser.test.ts
│   ├── treeViews/
│   │   └── nodes.test.ts
│   └── services/
│       └── pipelineService.test.ts
├── resources/
│   └── azure-pipelines.svg                   # Activity bar icon
├── package.json
├── tsconfig.json
├── esbuild.config.mjs
├── vitest.config.ts
├── .vscodeignore
└── .gitignore
```

---

## Task 1: Project Scaffolding

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `esbuild.config.mjs`
- Create: `vitest.config.ts`
- Create: `.vscodeignore`
- Create: `.gitignore`
- Create: `src/extension.ts`
- Create: `resources/azure-pipelines.svg`

- [ ] **Step 1: Initialize package.json**

```json
{
  "name": "vscode-azdo-pipelines-enhanced",
  "displayName": "Azure DevOps Pipelines Enhanced",
  "description": "Real-time Azure DevOps pipeline visibility in VS Code",
  "version": "0.1.0",
  "publisher": "psp-devops",
  "license": "MIT",
  "engines": {
    "vscode": "^1.85.0"
  },
  "categories": ["Other"],
  "activationEvents": [
    "workspaceContains:**/azure-pipelines.yml",
    "workspaceContains:**/.azuredevops/*.yml"
  ],
  "main": "./dist/extension.js",
  "contributes": {
    "viewsContainers": {
      "activitybar": [
        {
          "id": "azdo-pipelines",
          "title": "Azure Pipelines",
          "icon": "resources/azure-pipelines.svg"
        }
      ]
    },
    "views": {
      "azdo-pipelines": [
        {
          "id": "azdo-pipelines.welcome",
          "name": "Welcome",
          "when": "!azdo-pipelines.signed-in || !azdo-pipelines.has-repos"
        },
        {
          "id": "azdo-pipelines.pipelines",
          "name": "Pipelines",
          "when": "azdo-pipelines.signed-in && azdo-pipelines.has-repos"
        },
        {
          "id": "azdo-pipelines.current-branch",
          "name": "Current Branch",
          "when": "azdo-pipelines.signed-in && azdo-pipelines.has-repos"
        }
      ]
    },
    "viewsWelcome": [
      {
        "view": "azdo-pipelines.welcome",
        "contents": "Sign in to Azure DevOps to see your pipeline runs.\n[Sign In](command:azdo-pipelines.sign-in)",
        "when": "!azdo-pipelines.signed-in"
      },
      {
        "view": "azdo-pipelines.welcome",
        "contents": "No Azure DevOps repositories detected in this workspace.\n\nOpen a folder containing a git repository with an Azure DevOps remote.",
        "when": "azdo-pipelines.signed-in && !azdo-pipelines.has-repos"
      }
    ],
    "commands": [
      {
        "command": "azdo-pipelines.sign-in",
        "title": "Sign In to Azure DevOps",
        "category": "Azure Pipelines"
      },
      {
        "command": "azdo-pipelines.refresh",
        "title": "Refresh",
        "category": "Azure Pipelines",
        "icon": "$(refresh)"
      },
      {
        "command": "azdo-pipelines.open-in-browser",
        "title": "Open in Browser",
        "category": "Azure Pipelines",
        "icon": "$(link-external)"
      },
      {
        "command": "azdo-pipelines.open-log",
        "title": "Open Log",
        "category": "Azure Pipelines"
      }
    ],
    "menus": {
      "view/title": [
        {
          "command": "azdo-pipelines.refresh",
          "when": "view =~ /azdo-pipelines\\.(pipelines|current-branch)/",
          "group": "navigation"
        }
      ],
      "view/item/context": [
        {
          "command": "azdo-pipelines.open-in-browser",
          "when": "viewItem =~ /^(pipeline|run)$/",
          "group": "inline"
        },
        {
          "command": "azdo-pipelines.open-in-browser",
          "when": "viewItem =~ /^(pipeline|run)$/",
          "group": "navigation"
        }
      ],
      "commandPalette": [
        {
          "command": "azdo-pipelines.open-in-browser",
          "when": "false"
        },
        {
          "command": "azdo-pipelines.open-log",
          "when": "false"
        }
      ]
    }
  },
  "extensionDependencies": [
    "vscode.git"
  ],
  "scripts": {
    "build": "node esbuild.config.mjs",
    "watch": "node esbuild.config.mjs --watch",
    "test": "vitest run",
    "test:watch": "vitest",
    "package": "vsce package",
    "lint": "tsc --noEmit"
  },
  "devDependencies": {
    "@types/node": "^20.11.0",
    "@types/vscode": "^1.85.0",
    "esbuild": "^0.20.0",
    "typescript": "^5.3.0",
    "vitest": "^1.2.0",
    "@vscode/vsce": "^2.22.0"
  }
}
```

- [ ] **Step 2: Create tsconfig.json**

```json
{
  "compilerOptions": {
    "module": "commonjs",
    "target": "ES2022",
    "lib": ["ES2022"],
    "outDir": "dist",
    "rootDir": "src",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "resolveJsonModule": true,
    "declaration": true,
    "sourceMap": true
  },
  "include": ["src/**/*"],
  "exclude": ["node_modules", "dist", "test"]
}
```

- [ ] **Step 3: Create esbuild.config.mjs**

```javascript
import * as esbuild from "esbuild";

const watch = process.argv.includes("--watch");

const buildOptions = {
  entryPoints: ["src/extension.ts"],
  bundle: true,
  outfile: "dist/extension.js",
  external: ["vscode"],
  format: "cjs",
  platform: "node",
  target: "node18",
  sourcemap: true,
  minify: !watch,
};

if (watch) {
  const ctx = await esbuild.context(buildOptions);
  await ctx.watch();
  console.log("Watching for changes...");
} else {
  await esbuild.build(buildOptions);
  console.log("Build complete.");
}
```

- [ ] **Step 4: Create vitest.config.ts**

```typescript
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    include: ["test/**/*.test.ts"],
  },
});
```

- [ ] **Step 5: Create .vscodeignore**

```
src/**
test/**
node_modules/**
.vscode/**
tsconfig.json
vitest.config.ts
esbuild.config.mjs
docs/**
```

- [ ] **Step 6: Create .gitignore**

```
node_modules/
dist/
*.vsix
.vscode-test/
```

- [ ] **Step 7: Create minimal extension entry point**

Create `src/extension.ts`:

```typescript
import * as vscode from "vscode";

export function activate(context: vscode.ExtensionContext): void {
  console.log("Azure DevOps Pipelines Enhanced is now active");
}

export function deactivate(): void {
  // cleanup
}
```

- [ ] **Step 8: Create activity bar icon**

Create `resources/azure-pipelines.svg` — a simple pipeline icon:

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none">
  <path d="M2 3h4v2H2V3zm0 4h4v2H2V7zm0 4h4v2H2v-2zm6-8h6v2H8V3zm0 4h6v2H8V7zm0 4h6v2H8v-2z" fill="#0078d4"/>
  <path d="M6 4l2 1-2 1V4zm0 4l2 1-2 1V8z" fill="#0078d4"/>
</svg>
```

- [ ] **Step 9: Install dependencies and verify build**

Run:
```bash
npm install
npm run build
npm run lint
```
Expected: Clean build, no errors.

- [ ] **Step 10: Commit**

```bash
git init
git add -A
git commit -m "feat: scaffold VS Code extension project with build tooling"
```

---

## Task 2: Git Remote URL Parser

**Files:**
- Create: `src/git/repository.ts`
- Create: `test/git/repository.test.ts`

- [ ] **Step 1: Write failing tests for URL parsing**

Create `test/git/repository.test.ts`:

```typescript
import { describe, it, expect } from "vitest";
import { parseAzdoRemoteUrl, type AzdoRepoContext } from "../../src/git/repository";

describe("parseAzdoRemoteUrl", () => {
  it("parses https://dev.azure.com format", () => {
    const result = parseAzdoRemoteUrl("https://dev.azure.com/myorg/myproject/_git/myrepo");
    expect(result).toEqual({ org: "myorg", project: "myproject", repo: "myrepo" });
  });

  it("parses https with user@ prefix (PAT clone)", () => {
    const result = parseAzdoRemoteUrl("https://user@dev.azure.com/myorg/myproject/_git/myrepo");
    expect(result).toEqual({ org: "myorg", project: "myproject", repo: "myrepo" });
  });

  it("parses legacy visualstudio.com format", () => {
    const result = parseAzdoRemoteUrl("https://myorg.visualstudio.com/myproject/_git/myrepo");
    expect(result).toEqual({ org: "myorg", project: "myproject", repo: "myrepo" });
  });

  it("parses SSH format", () => {
    const result = parseAzdoRemoteUrl("git@ssh.dev.azure.com:v3/myorg/myproject/myrepo");
    expect(result).toEqual({ org: "myorg", project: "myproject", repo: "myrepo" });
  });

  it("returns undefined for non-AzDO URLs", () => {
    expect(parseAzdoRemoteUrl("https://github.com/user/repo.git")).toBeUndefined();
    expect(parseAzdoRemoteUrl("git@github.com:user/repo.git")).toBeUndefined();
  });

  it("returns undefined for malformed AzDO URLs", () => {
    expect(parseAzdoRemoteUrl("https://dev.azure.com/myorg")).toBeUndefined();
    expect(parseAzdoRemoteUrl("")).toBeUndefined();
  });

  it("handles trailing .git suffix", () => {
    const result = parseAzdoRemoteUrl("https://dev.azure.com/myorg/myproject/_git/myrepo.git");
    expect(result).toEqual({ org: "myorg", project: "myproject", repo: "myrepo" });
  });

  it("handles URL-encoded org/project names with spaces", () => {
    const result = parseAzdoRemoteUrl("https://dev.azure.com/my%20org/my%20project/_git/myrepo");
    expect(result).toEqual({ org: "my org", project: "my project", repo: "myrepo" });
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run test/git/repository.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement parseAzdoRemoteUrl**

Create `src/git/repository.ts`:

```typescript
export interface AzdoRepoContext {
  org: string;
  project: string;
  repo: string;
}

const AZDO_HTTPS_REGEX =
  /^https:\/\/(?:[^@]+@)?dev\.azure\.com\/([^/]+)\/([^/]+)\/_git\/([^/]+?)(?:\.git)?$/;

const AZDO_LEGACY_REGEX =
  /^https:\/\/([^.]+)\.visualstudio\.com\/([^/]+)\/_git\/([^/]+?)(?:\.git)?$/;

const AZDO_SSH_REGEX =
  /^git@ssh\.dev\.azure\.com:v3\/([^/]+)\/([^/]+)\/([^/]+?)(?:\.git)?$/;

export function parseAzdoRemoteUrl(url: string): AzdoRepoContext | undefined {
  for (const regex of [AZDO_HTTPS_REGEX, AZDO_LEGACY_REGEX, AZDO_SSH_REGEX]) {
    const match = url.match(regex);
    if (match) {
      return {
        org: decodeURIComponent(match[1]),
        project: decodeURIComponent(match[2]),
        repo: decodeURIComponent(match[3]),
      };
    }
  }
  return undefined;
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run test/git/repository.test.ts`
Expected: All 8 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add src/git/repository.ts test/git/repository.test.ts
git commit -m "feat: add git remote URL parser for Azure DevOps"
```

---

## Task 3: AzDO REST API Client with ETag Caching

**Files:**
- Create: `src/api/types.ts`
- Create: `src/api/azdo-client.ts`
- Create: `test/api/azdo-client.test.ts`

- [ ] **Step 1: Define API response types**

Create `src/api/types.ts`:

```typescript
export interface AzdoPipelineRef {
  id: number;
  name: string;
  folder: string;
  revision: number;
}

export interface AzdoPipelinesResponse {
  count: number;
  value: AzdoPipelineRef[];
}

export interface AzdoBuild {
  id: number;
  buildNumber: string;
  status: "all" | "cancelling" | "completed" | "inProgress" | "none" | "notStarted" | "postponed";
  result: "canceled" | "failed" | "none" | "partiallySucceeded" | "succeeded" | undefined;
  sourceBranch: string;
  sourceVersion: string;
  definition: { id: number; name: string };
  project: { id: string; name: string };
  requestedFor: { displayName: string };
  startTime: string | undefined;
  finishTime: string | undefined;
  queueTime: string;
  triggerInfo: Record<string, string>;
  repository: { id: string; name: string; type: string };
  _links: { web: { href: string } };
}

export interface AzdoBuildsResponse {
  count: number;
  value: AzdoBuild[];
}

export interface AzdoTimelineRecord {
  id: string;
  parentId: string | undefined;
  type: "Stage" | "Phase" | "Job" | "Task" | "Checkpoint" | "CheckpointApproval" | string;
  name: string;
  state: "completed" | "inProgress" | "pending" | string;
  result: "abandoned" | "canceled" | "failed" | "skipped" | "succeeded" | "succeededWithIssues" | undefined;
  startTime: string | undefined;
  finishTime: string | undefined;
  order: number;
  log: { id: number; url: string } | undefined;
  identifier: string | undefined;
}

export interface AzdoTimeline {
  records: AzdoTimelineRecord[];
  id: string;
  changeId: number;
  lastChangedBy: string;
  lastChangedOn: string;
}
```

- [ ] **Step 2: Write failing tests for the API client**

Create `test/api/azdo-client.test.ts`:

```typescript
import { describe, it, expect, vi, beforeEach } from "vitest";
import { AzdoClient } from "../../src/api/azdo-client";

describe("AzdoClient", () => {
  let client: AzdoClient;
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockFetch = vi.fn();
    client = new AzdoClient("myorg", () => Promise.resolve("fake-token"), mockFetch);
  });

  it("prepends base URL and attaches auth header", async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers(),
      json: () => Promise.resolve({ value: [] }),
    });

    await client.get("myproject/_apis/pipelines?api-version=7.1");

    expect(mockFetch).toHaveBeenCalledWith(
      "https://dev.azure.com/myorg/myproject/_apis/pipelines?api-version=7.1",
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Bearer fake-token",
        }),
      })
    );
  });

  it("returns undefined on 304 Not Modified", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: new Headers({ ETag: '"abc123"' }),
      json: () => Promise.resolve({ value: [{ id: 1 }] }),
    });
    await client.get("myproject/_apis/pipelines?api-version=7.1");

    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 304,
      headers: new Headers(),
      json: () => Promise.reject(new Error("should not parse")),
    });
    const result = await client.get("myproject/_apis/pipelines?api-version=7.1");
    expect(result).toBeUndefined();
  });

  it("sends If-None-Match header when ETag is cached", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: new Headers({ ETag: '"abc123"' }),
      json: () => Promise.resolve({ value: [] }),
    });
    await client.get("myproject/_apis/pipelines?api-version=7.1");

    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 304,
      headers: new Headers(),
      json: () => Promise.reject(new Error("should not parse")),
    });
    await client.get("myproject/_apis/pipelines?api-version=7.1");

    expect(mockFetch.mock.calls[1][1].headers["If-None-Match"]).toBe('"abc123"');
  });

  it("throws on non-ok responses", async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 401,
      statusText: "Unauthorized",
      headers: new Headers(),
      text: () => Promise.resolve("Unauthorized"),
    });

    await expect(client.get("myproject/_apis/pipelines?api-version=7.1")).rejects.toThrow("401");
  });
});
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `npx vitest run test/api/azdo-client.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 4: Implement AzdoClient**

Create `src/api/azdo-client.ts`:

```typescript
export class AzdoApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly statusText: string,
    public readonly body: string
  ) {
    super(`AzDO API error: ${status} ${statusText}`);
    this.name = "AzdoApiError";
  }
}

type FetchFn = typeof globalThis.fetch;

export class AzdoClient {
  private readonly baseUrl: string;
  private readonly etagCache = new Map<string, string>();

  constructor(
    org: string,
    private readonly getToken: () => Promise<string>,
    private readonly fetchFn: FetchFn = globalThis.fetch
  ) {
    this.baseUrl = `https://dev.azure.com/${encodeURIComponent(org)}/`;
  }

  async get<T>(path: string): Promise<T | undefined> {
    const url = this.baseUrl + path;
    const token = await this.getToken();

    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    };

    const cachedEtag = this.etagCache.get(url);
    if (cachedEtag) {
      headers["If-None-Match"] = cachedEtag;
    }

    const response = await this.fetchFn(url, { headers });

    if (response.status === 304) {
      return undefined;
    }

    if (!response.ok) {
      const body = await response.text();
      throw new AzdoApiError(response.status, response.statusText, body);
    }

    const etag = response.headers.get("ETag");
    if (etag) {
      this.etagCache.set(url, etag);
    }

    return (await response.json()) as T;
  }

  async getText(path: string): Promise<string | undefined> {
    const url = this.baseUrl + path;
    const token = await this.getToken();

    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      Accept: "text/plain",
    };

    const response = await this.fetchFn(url, { headers });

    if (response.status === 304) {
      return undefined;
    }

    if (!response.ok) {
      const body = await response.text();
      throw new AzdoApiError(response.status, response.statusText, body);
    }

    return await response.text();
  }
}
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run test/api/azdo-client.test.ts`
Expected: All 4 tests PASS.

- [ ] **Step 6: Commit**

```bash
git add src/api/ test/api/
git commit -m "feat: add AzDO REST API client with ETag conditional request support"
```

---

## Task 4: Domain Model and Timeline Tree Assembly

**Files:**
- Create: `src/model/types.ts`
- Create: `test/model/types.test.ts`

- [ ] **Step 1: Write failing tests for timeline assembly**

Create `test/model/types.test.ts`:

```typescript
import { describe, it, expect } from "vitest";
import { buildTimelineTree, type TimelineNode } from "../../src/model/types";
import type { AzdoTimelineRecord } from "../../src/api/types";

function makeRecord(overrides: Partial<AzdoTimelineRecord> & { id: string; type: string; name: string }): AzdoTimelineRecord {
  return {
    parentId: undefined,
    state: "completed",
    result: "succeeded",
    startTime: "2026-01-01T00:00:00Z",
    finishTime: "2026-01-01T00:01:00Z",
    order: 0,
    log: undefined,
    identifier: undefined,
    ...overrides,
  };
}

describe("buildTimelineTree", () => {
  it("builds a stage > job > task hierarchy", () => {
    const records: AzdoTimelineRecord[] = [
      makeRecord({ id: "s1", type: "Stage", name: "Build", order: 1 }),
      makeRecord({ id: "j1", type: "Job", name: "BuildJob", parentId: "s1", order: 1 }),
      makeRecord({ id: "t1", type: "Task", name: "Restore", parentId: "j1", order: 1, log: { id: 10, url: "" } }),
      makeRecord({ id: "t2", type: "Task", name: "Compile", parentId: "j1", order: 2, log: { id: 11, url: "" } }),
    ];

    const tree = buildTimelineTree(records);

    expect(tree).toHaveLength(1);
    expect(tree[0].record.name).toBe("Build");
    expect(tree[0].children).toHaveLength(1);
    expect(tree[0].children[0].record.name).toBe("BuildJob");
    expect(tree[0].children[0].children).toHaveLength(2);
    expect(tree[0].children[0].children[0].record.name).toBe("Restore");
    expect(tree[0].children[0].children[1].record.name).toBe("Compile");
  });

  it("sorts children by order", () => {
    const records: AzdoTimelineRecord[] = [
      makeRecord({ id: "s1", type: "Stage", name: "Build", order: 1 }),
      makeRecord({ id: "j1", type: "Job", name: "Second", parentId: "s1", order: 2 }),
      makeRecord({ id: "j2", type: "Job", name: "First", parentId: "s1", order: 1 }),
    ];

    const tree = buildTimelineTree(records);
    expect(tree[0].children[0].record.name).toBe("First");
    expect(tree[0].children[1].record.name).toBe("Second");
  });

  it("filters out Checkpoint types", () => {
    const records: AzdoTimelineRecord[] = [
      makeRecord({ id: "s1", type: "Stage", name: "Deploy", order: 1 }),
      makeRecord({ id: "cp1", type: "Checkpoint", name: "Approval", parentId: "s1", order: 0 }),
      makeRecord({ id: "j1", type: "Job", name: "DeployJob", parentId: "s1", order: 1 }),
    ];

    const tree = buildTimelineTree(records);
    expect(tree[0].children).toHaveLength(1);
    expect(tree[0].children[0].record.name).toBe("DeployJob");
  });

  it("handles single-stage pipelines (implicit stage)", () => {
    const records: AzdoTimelineRecord[] = [
      makeRecord({ id: "s1", type: "Stage", name: "__default", order: 1 }),
      makeRecord({ id: "j1", type: "Job", name: "Job", parentId: "s1", order: 1 }),
      makeRecord({ id: "t1", type: "Task", name: "Step1", parentId: "j1", order: 1 }),
    ];

    const tree = buildTimelineTree(records);
    expect(tree).toHaveLength(1);
    expect(tree[0].record.name).toBe("__default");
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run test/model/types.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement domain types and buildTimelineTree**

Create `src/model/types.ts`:

```typescript
import type { AzdoTimelineRecord } from "../api/types";

export interface TimelineNode {
  record: AzdoTimelineRecord;
  children: TimelineNode[];
}

const FILTERED_TYPES = new Set(["Checkpoint", "CheckpointApproval"]);

export function buildTimelineTree(records: AzdoTimelineRecord[]): TimelineNode[] {
  const filtered = records.filter((r) => !FILTERED_TYPES.has(r.type));
  const nodeMap = new Map<string, TimelineNode>();

  for (const record of filtered) {
    nodeMap.set(record.id, { record, children: [] });
  }

  const roots: TimelineNode[] = [];

  for (const record of filtered) {
    const node = nodeMap.get(record.id)!;
    if (record.parentId && nodeMap.has(record.parentId)) {
      nodeMap.get(record.parentId)!.children.push(node);
    } else {
      roots.push(node);
    }
  }

  const sortChildren = (nodes: TimelineNode[]): void => {
    nodes.sort((a, b) => a.record.order - b.record.order);
    for (const node of nodes) {
      sortChildren(node.children);
    }
  };

  sortChildren(roots);
  return roots;
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run test/model/types.test.ts`
Expected: All 4 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add src/model/ test/model/
git commit -m "feat: add domain types and timeline tree assembly from flat records"
```

---

## Task 5: Authentication Module

**Files:**
- Create: `src/auth/auth.ts`

- [ ] **Step 1: Implement auth module**

Create `src/auth/auth.ts`:

```typescript
import * as vscode from "vscode";

const AZDO_RESOURCE_ID = "499b84ac-1321-427f-aa17-267ca6975798";
const SCOPES = [`${AZDO_RESOURCE_ID}/.default`];

export class AzdoAuthService {
  private session: vscode.AuthenticationSession | undefined;

  async getToken(): Promise<string> {
    if (!this.session) {
      this.session = await this.getSession(true);
    }
    return this.session!.accessToken;
  }

  async signIn(): Promise<vscode.AuthenticationSession | undefined> {
    this.session = await vscode.authentication.getSession("microsoft", SCOPES, {
      createIfNone: true,
    });
    return this.session;
  }

  async getSession(silent: boolean = false): Promise<vscode.AuthenticationSession | undefined> {
    try {
      this.session = await vscode.authentication.getSession(
        "microsoft",
        SCOPES,
        silent ? { silent: true } : { createIfNone: true }
      );
      return this.session;
    } catch {
      this.session = undefined;
      return undefined;
    }
  }

  isSignedIn(): boolean {
    return this.session !== undefined;
  }

  onDidChangeSession(callback: () => void): vscode.Disposable {
    return vscode.authentication.onDidChangeSessions((e) => {
      if (e.provider.id === "microsoft") {
        this.session = undefined;
        callback();
      }
    });
  }
}
```

- [ ] **Step 2: Verify build compiles**

Run: `npm run lint`
Expected: No type errors.

- [ ] **Step 3: Commit**

```bash
git add src/auth/auth.ts
git commit -m "feat: add Microsoft auth integration for Azure DevOps"
```

---

## Task 6: Pipeline Service (Central Data Layer)

**Files:**
- Create: `src/services/pipelineService.ts`
- Create: `test/services/pipelineService.test.ts`

- [ ] **Step 1: Write failing tests for PipelineService**

Create `test/services/pipelineService.test.ts`:

```typescript
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { PipelineService } from "../../src/services/pipelineService";
import type { AzdoClient } from "../../src/api/azdo-client";
import type { AzdoPipelinesResponse, AzdoBuildsResponse, AzdoTimeline } from "../../src/api/types";

function createMockClient(): AzdoClient {
  return {
    get: vi.fn(),
    getText: vi.fn(),
  } as unknown as AzdoClient;
}

describe("PipelineService", () => {
  let service: PipelineService;
  let mockClient: AzdoClient;

  beforeEach(() => {
    mockClient = createMockClient();
    service = new PipelineService(mockClient, "myproject", "myrepo");
  });

  afterEach(() => {
    service.dispose();
  });

  it("fetches pipelines", async () => {
    const response: AzdoPipelinesResponse = {
      count: 1,
      value: [{ id: 1, name: "CI", folder: "\\", revision: 1 }],
    };
    vi.mocked(mockClient.get).mockResolvedValue(response);

    const pipelines = await service.getPipelines();
    expect(pipelines).toHaveLength(1);
    expect(pipelines[0].name).toBe("CI");
  });

  it("fetches builds for a pipeline", async () => {
    const response: AzdoBuildsResponse = {
      count: 1,
      value: [{
        id: 100,
        buildNumber: "20260324.1",
        status: "completed",
        result: "succeeded",
        sourceBranch: "refs/heads/main",
        sourceVersion: "abc123",
        definition: { id: 1, name: "CI" },
        project: { id: "proj1", name: "myproject" },
        requestedFor: { displayName: "User" },
        startTime: "2026-03-24T10:00:00Z",
        finishTime: "2026-03-24T10:05:00Z",
        queueTime: "2026-03-24T09:59:00Z",
        triggerInfo: {},
        repository: { id: "repo1", name: "myrepo", type: "TfsGit" },
        _links: { web: { href: "https://dev.azure.com/myorg/myproject/_build/results?buildId=100" } },
      }],
    };
    vi.mocked(mockClient.get).mockResolvedValue(response);

    const builds = await service.getBuilds(1);
    expect(builds).toHaveLength(1);
    expect(builds[0].buildNumber).toBe("20260324.1");
  });

  it("returns cached data when API returns undefined (304)", async () => {
    const response: AzdoPipelinesResponse = {
      count: 1,
      value: [{ id: 1, name: "CI", folder: "\\", revision: 1 }],
    };
    vi.mocked(mockClient.get).mockResolvedValueOnce(response);
    const first = await service.getPipelines();

    vi.mocked(mockClient.get).mockResolvedValueOnce(undefined);
    const second = await service.getPipelines();

    expect(second).toEqual(first);
  });

  it("fetches timeline for a build", async () => {
    const timeline: AzdoTimeline = {
      records: [
        {
          id: "s1", parentId: undefined, type: "Stage", name: "Build",
          state: "completed", result: "succeeded",
          startTime: "2026-01-01T00:00:00Z", finishTime: "2026-01-01T00:01:00Z",
          order: 1, log: undefined, identifier: "Build",
        },
      ],
      id: "tl1", changeId: 1, lastChangedBy: "system", lastChangedOn: "2026-01-01T00:01:00Z",
    };
    vi.mocked(mockClient.get).mockResolvedValue(timeline);

    const result = await service.getTimeline(100);
    expect(result).toHaveLength(1);
    expect(result[0].record.name).toBe("Build");
  });

  it("emits change event when data changes", async () => {
    const listener = vi.fn();
    service.onDidChange(listener);

    const response: AzdoPipelinesResponse = {
      count: 1,
      value: [{ id: 1, name: "CI", folder: "\\", revision: 1 }],
    };
    vi.mocked(mockClient.get).mockResolvedValue(response);
    await service.getPipelines();

    expect(listener).toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run test/services/pipelineService.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement PipelineService**

Create `src/services/pipelineService.ts`:

```typescript
import { EventEmitter } from "events";
import type { AzdoClient } from "../api/azdo-client";
import type {
  AzdoPipelineRef,
  AzdoPipelinesResponse,
  AzdoBuild,
  AzdoBuildsResponse,
  AzdoTimeline,
} from "../api/types";
import { buildTimelineTree, type TimelineNode } from "../model/types";

export class PipelineService {
  private readonly emitter = new EventEmitter();
  private pipelinesCache: AzdoPipelineRef[] | undefined;
  private buildsCache = new Map<number, AzdoBuild[]>();
  private timelineCache = new Map<number, { changeId: number; tree: TimelineNode[] }>();
  private pollingTimers: ReturnType<typeof setInterval>[] = [];

  constructor(
    private readonly client: AzdoClient,
    private readonly project: string,
    private readonly repositoryId: string
  ) {}

  async getPipelines(): Promise<AzdoPipelineRef[]> {
    const proj = encodeURIComponent(this.project);
    const response = await this.client.get<AzdoPipelinesResponse>(
      `${proj}/_apis/pipelines?api-version=7.1`
    );

    if (response === undefined) {
      return this.pipelinesCache ?? [];
    }

    this.pipelinesCache = response.value;
    this.emitter.emit("change");
    return response.value;
  }

  async getBuilds(definitionId?: number, branchName?: string, top: number = 20): Promise<AzdoBuild[]> {
    const proj = encodeURIComponent(this.project);
    let path = `${proj}/_apis/build/builds?repositoryId=${encodeURIComponent(this.repositoryId)}&repositoryType=TfsGit&api-version=7.1&$top=${top}`;
    if (definitionId !== undefined) {
      path += `&definitions=${definitionId}`;
    }
    if (branchName) {
      path += `&branchName=${encodeURIComponent(branchName)}`;
    }

    const cacheKey = `${definitionId ?? 0}:${branchName ?? ""}`;
    const response = await this.client.get<AzdoBuildsResponse>(path);

    if (response === undefined) {
      return this.buildsCache.get(cacheKey) ?? [];
    }

    this.buildsCache.set(cacheKey, response.value);
    this.emitter.emit("change");
    return response.value;
  }

  async getTimeline(buildId: number): Promise<TimelineNode[]> {
    const proj = encodeURIComponent(this.project);
    const path = `${proj}/_apis/build/builds/${buildId}/timeline?api-version=7.1`;
    const response = await this.client.get<AzdoTimeline>(path);

    if (response === undefined) {
      return this.timelineCache.get(buildId)?.tree ?? [];
    }

    const cached = this.timelineCache.get(buildId);
    if (cached && cached.changeId === response.changeId) {
      return cached.tree;
    }

    const tree = buildTimelineTree(response.records);
    this.timelineCache.set(buildId, { changeId: response.changeId, tree });
    this.emitter.emit("change");
    return tree;
  }

  async getLogContent(buildId: number, logId: number): Promise<string | undefined> {
    const proj = encodeURIComponent(this.project);
    return this.client.getText(
      `${proj}/_apis/build/builds/${buildId}/logs/${logId}?api-version=7.1`
    );
  }

  startPolling(activeRunIds: Set<number>): void {
    this.stopPolling();

    // Poll for new runs every 30s
    const runsTimer = setInterval(() => {
      this.getPipelines().catch(() => {});
    }, 30_000);
    this.pollingTimers.push(runsTimer);

    // Poll active runs every 2s
    for (const buildId of activeRunIds) {
      const timer = setInterval(() => {
        this.getTimeline(buildId).catch(() => {});
      }, 2_000);
      this.pollingTimers.push(timer);
    }
  }

  stopPolling(): void {
    for (const timer of this.pollingTimers) {
      clearInterval(timer);
    }
    this.pollingTimers = [];
  }

  onDidChange(listener: () => void): void {
    this.emitter.on("change", listener);
  }

  removeChangeListener(listener: () => void): void {
    this.emitter.off("change", listener);
  }

  dispose(): void {
    this.stopPolling();
    this.emitter.removeAllListeners();
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run test/services/pipelineService.test.ts`
Expected: All 5 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add src/services/ test/services/
git commit -m "feat: add PipelineService with caching, polling, and change events"
```

---

## Task 7: Tree View Nodes

**Files:**
- Create: `src/treeViews/nodes.ts`
- Create: `src/treeViews/nodeCache.ts`
- Create: `test/treeViews/nodes.test.ts`

- [ ] **Step 1: Write failing tests for tree node creation**

Create `test/treeViews/nodes.test.ts`:

```typescript
import { describe, it, expect } from "vitest";
import {
  createPipelineNode,
  createRunNode,
  createTimelineNode,
  type TreeNode,
} from "../../src/treeViews/nodes";
import type { AzdoPipelineRef, AzdoBuild } from "../../src/api/types";
import type { TimelineNode } from "../../src/model/types";

describe("createPipelineNode", () => {
  it("creates a pipeline node with correct label and context", () => {
    const pipeline: AzdoPipelineRef = { id: 1, name: "CI Pipeline", folder: "\\", revision: 1 };
    const node = createPipelineNode(pipeline, "myorg", "myproject");

    expect(node.label).toBe("CI Pipeline");
    expect(node.contextValue).toBe("pipeline");
    expect(node.collapsibleState).toBe("collapsed");
  });
});

describe("createRunNode", () => {
  const baseBuild: AzdoBuild = {
    id: 100,
    buildNumber: "20260324.1",
    status: "completed",
    result: "succeeded",
    sourceBranch: "refs/heads/main",
    sourceVersion: "abc123",
    definition: { id: 1, name: "CI" },
    project: { id: "proj1", name: "myproject" },
    requestedFor: { displayName: "User" },
    startTime: "2026-03-24T10:00:00Z",
    finishTime: "2026-03-24T10:05:00Z",
    queueTime: "2026-03-24T09:59:00Z",
    triggerInfo: { "ci.sourceBranch": "refs/heads/main", "ci.message": "Fix the bug" },
    repository: { id: "repo1", name: "myrepo", type: "TfsGit" },
    _links: { web: { href: "https://dev.azure.com/myorg/myproject/_build/results?buildId=100" } },
  };

  it("creates a run node with build number and branch", () => {
    const node = createRunNode(baseBuild);
    expect(node.label).toContain("#20260324.1");
    expect(node.contextValue).toBe("run");
  });

  it("uses succeeded icon for completed/succeeded", () => {
    const node = createRunNode(baseBuild);
    expect(node.iconId).toBe("pass");
  });

  it("uses error icon for completed/failed", () => {
    const node = createRunNode({ ...baseBuild, result: "failed" });
    expect(node.iconId).toBe("error");
  });

  it("uses loading icon for inProgress", () => {
    const node = createRunNode({ ...baseBuild, status: "inProgress", result: undefined });
    expect(node.iconId).toBe("loading~spin");
  });

  it("uses clock icon for notStarted", () => {
    const node = createRunNode({ ...baseBuild, status: "notStarted", result: undefined });
    expect(node.iconId).toBe("watch");
  });
});

describe("createTimelineNode", () => {
  it("creates a stage node", () => {
    const timelineNode: TimelineNode = {
      record: {
        id: "s1", parentId: undefined, type: "Stage", name: "Build",
        state: "completed", result: "succeeded",
        startTime: "2026-01-01T00:00:00Z", finishTime: "2026-01-01T00:01:00Z",
        order: 1, log: undefined, identifier: "Build",
      },
      children: [],
    };
    const node = createTimelineNode(timelineNode, 100, "myorg", "myproject");
    expect(node.label).toBe("Build");
    expect(node.contextValue).toBe("stage");
  });

  it("creates a task node with log command", () => {
    const timelineNode: TimelineNode = {
      record: {
        id: "t1", parentId: "j1", type: "Task", name: "Run Tests",
        state: "completed", result: "succeeded",
        startTime: "2026-01-01T00:00:00Z", finishTime: "2026-01-01T00:01:00Z",
        order: 1, log: { id: 10, url: "" }, identifier: "RunTests",
      },
      children: [],
    };
    const node = createTimelineNode(timelineNode, 100, "myorg", "myproject");
    expect(node.contextValue).toBe("task");
    expect(node.command).toBeDefined();
    expect(node.command!.command).toBe("azdo-pipelines.open-log");
    expect(node.command!.arguments).toEqual(["myorg", "myproject", 100, 10]);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run test/treeViews/nodes.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement tree nodes**

Create `src/treeViews/nodes.ts`:

```typescript
import type { AzdoPipelineRef, AzdoBuild } from "../api/types";
import type { TimelineNode } from "../model/types";

export interface TreeNode {
  id: string;
  label: string;
  description?: string;
  tooltip?: string;
  contextValue: string;
  collapsibleState: "collapsed" | "expanded" | "none";
  iconId?: string;
  command?: {
    command: string;
    title: string;
    arguments?: unknown[];
  };
  pipeline?: AzdoPipelineRef;
  build?: AzdoBuild;
  timelineNode?: TimelineNode;
  buildId?: number;
  org?: string;
  project?: string;
}

function getRunStatusIcon(status: string, result: string | undefined): string {
  if (status === "inProgress" || status === "cancelling") {
    return "loading~spin";
  }
  if (status === "notStarted" || status === "postponed") {
    return "watch";
  }
  if (status === "completed") {
    switch (result) {
      case "succeeded": return "pass";
      case "failed": return "error";
      case "partiallySucceeded": return "warning";
      case "canceled": return "circle-slash";
      default: return "question";
    }
  }
  return "question";
}

function getTimelineStatusIcon(state: string, result: string | undefined): string {
  if (state === "inProgress") {
    return "loading~spin";
  }
  if (state === "pending") {
    return "watch";
  }
  if (state === "completed") {
    switch (result) {
      case "succeeded": return "pass";
      case "failed": return "error";
      case "succeededWithIssues": return "warning";
      case "canceled":
      case "abandoned": return "circle-slash";
      case "skipped": return "debug-step-over";
      default: return "question";
    }
  }
  return "question";
}

function formatDuration(startTime: string | undefined, finishTime: string | undefined): string {
  if (!startTime || !finishTime) {
    return "";
  }
  const ms = new Date(finishTime).getTime() - new Date(startTime).getTime();
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) {
    return `${seconds}s`;
  }
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  if (minutes < 60) {
    return `${minutes}m ${remainingSeconds}s`;
  }
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return `${hours}h ${remainingMinutes}m`;
}

function formatRelativeTime(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) {
    return "just now";
  }
  if (minutes < 60) {
    return `${minutes}m ago`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours}h ago`;
  }
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function shortBranch(sourceBranch: string): string {
  return sourceBranch.replace(/^refs\/heads\//, "");
}

export function createPipelineNode(
  pipeline: AzdoPipelineRef,
  org: string,
  project: string
): TreeNode {
  return {
    id: `pipeline:${org}/${project}/${pipeline.id}`,
    label: pipeline.name,
    contextValue: "pipeline",
    collapsibleState: "collapsed",
    iconId: "rocket",
    pipeline,
    org,
    project,
  };
}

export function createRunNode(build: AzdoBuild, org?: string, project?: string): TreeNode {
  const branch = shortBranch(build.sourceBranch);
  const time = build.finishTime ?? build.startTime ?? build.queueTime;
  const commitMessage = build.triggerInfo?.["ci.message"]?.split("\n")[0] ?? "";

  const label = `#${build.buildNumber}`;
  const description = commitMessage
    ? `${commitMessage} (${branch}, ${formatRelativeTime(time)})`
    : `${branch}, ${formatRelativeTime(time)}`;

  return {
    id: `run:${build.project.name}/${build.definition.id}/${build.id}`,
    label,
    description,
    tooltip: `${build.definition.name} #${build.buildNumber}\nBranch: ${branch}\nStatus: ${build.status}${build.result ? ` (${build.result})` : ""}\nRequested by: ${build.requestedFor.displayName}`,
    contextValue: "run",
    collapsibleState: build.status === "completed" ? "collapsed" : "expanded",
    iconId: getRunStatusIcon(build.status, build.result),
    build,
    buildId: build.id,
    org,
    project,
  };
}

function timelineContextValue(type: string): string {
  switch (type) {
    case "Stage": return "stage";
    case "Phase":
    case "Job": return "job";
    case "Task": return "task";
    default: return "timeline";
  }
}

export function createTimelineNode(node: TimelineNode, buildId: number, org?: string, project?: string): TreeNode {
  const record = node.record;
  const hasChildren = node.children.length > 0;
  const duration = formatDuration(record.startTime, record.finishTime);

  const treeNode: TreeNode = {
    id: `timeline:${buildId}/${record.id}`,
    label: record.name,
    description: duration || undefined,
    contextValue: timelineContextValue(record.type),
    collapsibleState: hasChildren ? "collapsed" : "none",
    iconId: getTimelineStatusIcon(record.state, record.result),
    timelineNode: node,
    buildId,
    org,
    project,
  };

  if (record.type === "Task" && record.log) {
    treeNode.command = {
      command: "azdo-pipelines.open-log",
      title: "Open Log",
      arguments: [org, project, buildId, record.log.id],
    };
  }

  return treeNode;
}
```

- [ ] **Step 4: Implement node cache**

Create `src/treeViews/nodeCache.ts`:

```typescript
import type { TreeNode } from "./nodes";

export class NodeCache {
  private cache = new Map<string, TreeNode>();

  getOrCreate(node: TreeNode): TreeNode {
    const existing = this.cache.get(node.id);
    if (existing) {
      Object.assign(existing, node);
      return existing;
    }
    this.cache.set(node.id, node);
    return node;
  }

  clear(): void {
    this.cache.clear();
  }
}
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run test/treeViews/nodes.test.ts`
Expected: All 8 tests PASS.

- [ ] **Step 6: Commit**

```bash
git add src/treeViews/nodes.ts src/treeViews/nodeCache.ts test/treeViews/
git commit -m "feat: add tree view node types, factories, and identity cache"
```

---

## Task 8: Pipelines TreeDataProvider

**Files:**
- Create: `src/treeViews/pipelinesTreeDataProvider.ts`

- [ ] **Step 1: Implement PipelinesTreeDataProvider**

Create `src/treeViews/pipelinesTreeDataProvider.ts`:

```typescript
import * as vscode from "vscode";
import type { PipelineService } from "../services/pipelineService";
import type { AzdoRepoContext } from "../git/repository";
import { NodeCache } from "./nodeCache";
import {
  createPipelineNode,
  createRunNode,
  createTimelineNode,
  type TreeNode,
} from "./nodes";

export class PipelinesTreeDataProvider implements vscode.TreeDataProvider<TreeNode> {
  private readonly _onDidChangeTreeData = new vscode.EventEmitter<TreeNode | undefined>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  private readonly nodeCache = new NodeCache();

  constructor(
    private readonly services: Map<string, { service: PipelineService; context: AzdoRepoContext }>,
  ) {
    for (const { service } of services.values()) {
      service.onDidChange(() => this.refresh());
    }
  }

  refresh(): void {
    this._onDidChangeTreeData.fire(undefined);
  }

  getTreeItem(element: TreeNode): vscode.TreeItem {
    const item = new vscode.TreeItem(
      element.label,
      element.collapsibleState === "collapsed"
        ? vscode.TreeItemCollapsibleState.Collapsed
        : element.collapsibleState === "expanded"
          ? vscode.TreeItemCollapsibleState.Expanded
          : vscode.TreeItemCollapsibleState.None
    );

    item.id = element.id;
    item.description = element.description;
    item.tooltip = element.tooltip;
    item.contextValue = element.contextValue;

    if (element.iconId) {
      item.iconPath = new vscode.ThemeIcon(element.iconId);
    }

    if (element.command) {
      item.command = element.command;
    }

    return item;
  }

  async getChildren(element?: TreeNode): Promise<TreeNode[]> {
    if (!element) {
      return this.getRootNodes();
    }

    if (element.contextValue === "pipeline" && element.pipeline) {
      return this.getRunNodes(element);
    }

    if (element.contextValue === "run" && element.buildId) {
      return this.getTimelineRootNodes(element);
    }

    if (element.timelineNode && element.timelineNode.children.length > 0) {
      return element.timelineNode.children.map((child) =>
        this.nodeCache.getOrCreate(createTimelineNode(child, element.buildId!, element.org, element.project))
      );
    }

    return [];
  }

  private async getRootNodes(): Promise<TreeNode[]> {
    const nodes: TreeNode[] = [];
    for (const { service, context } of this.services.values()) {
      const pipelines = await service.getPipelines();
      for (const pipeline of pipelines) {
        nodes.push(
          this.nodeCache.getOrCreate(
            createPipelineNode(pipeline, context.org, context.project)
          )
        );
      }
    }
    return nodes;
  }

  private async getRunNodes(element: TreeNode): Promise<TreeNode[]> {
    const key = `${element.org}/${element.project}`;
    const entry = this.services.get(key);
    if (!entry) {
      return [];
    }

    const builds = await entry.service.getBuilds(element.pipeline!.id);
    return builds.map((build) => this.nodeCache.getOrCreate(createRunNode(build, element.org, element.project)));
  }

  private async getTimelineRootNodes(element: TreeNode): Promise<TreeNode[]> {
    // Use the run node's org/project to look up the correct service
    const key = `${element.org}/${element.project}`;
    const entry = this.services.get(key);
    if (!entry) {
      return [];
    }

    const tree = await entry.service.getTimeline(element.buildId!);
    if (tree.length === 0) {
      return [];
    }

    if (tree.length === 1 && tree[0].record.name === "__default") {
      return tree[0].children.map((child) =>
        this.nodeCache.getOrCreate(createTimelineNode(child, element.buildId!, element.org, element.project))
      );
    }
    return tree.map((node) =>
      this.nodeCache.getOrCreate(createTimelineNode(node, element.buildId!, element.org, element.project))
    );
  }

  dispose(): void {
    this._onDidChangeTreeData.dispose();
  }
}
```

- [ ] **Step 2: Verify build compiles**

Run: `npm run lint`
Expected: No type errors.

- [ ] **Step 3: Commit**

```bash
git add src/treeViews/pipelinesTreeDataProvider.ts
git commit -m "feat: add PipelinesTreeDataProvider with pipeline/run/timeline hierarchy"
```

---

## Task 9: Current Branch TreeDataProvider

**Files:**
- Create: `src/treeViews/currentBranchTreeDataProvider.ts`

- [ ] **Step 1: Implement CurrentBranchTreeDataProvider**

Create `src/treeViews/currentBranchTreeDataProvider.ts`:

```typescript
import * as vscode from "vscode";
import type { PipelineService } from "../services/pipelineService";
import type { AzdoRepoContext } from "../git/repository";
import { NodeCache } from "./nodeCache";
import {
  createPipelineNode,
  createRunNode,
  createTimelineNode,
  type TreeNode,
} from "./nodes";

export class CurrentBranchTreeDataProvider implements vscode.TreeDataProvider<TreeNode> {
  private readonly _onDidChangeTreeData = new vscode.EventEmitter<TreeNode | undefined>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  private readonly nodeCache = new NodeCache();
  private currentBranch: string | undefined;

  constructor(
    private readonly services: Map<string, { service: PipelineService; context: AzdoRepoContext }>,
  ) {
    for (const { service } of services.values()) {
      service.onDidChange(() => this.refresh());
    }
  }

  setBranch(branchName: string | undefined): void {
    if (this.currentBranch !== branchName) {
      this.currentBranch = branchName;
      this.refresh();
    }
  }

  refresh(): void {
    this._onDidChangeTreeData.fire(undefined);
  }

  getTreeItem(element: TreeNode): vscode.TreeItem {
    const item = new vscode.TreeItem(
      element.label,
      element.collapsibleState === "collapsed"
        ? vscode.TreeItemCollapsibleState.Collapsed
        : element.collapsibleState === "expanded"
          ? vscode.TreeItemCollapsibleState.Expanded
          : vscode.TreeItemCollapsibleState.None
    );

    item.id = `cb:${element.id}`;
    item.description = element.description;
    item.tooltip = element.tooltip;
    item.contextValue = element.contextValue;

    if (element.iconId) {
      item.iconPath = new vscode.ThemeIcon(element.iconId);
    }

    if (element.command) {
      item.command = element.command;
    }

    return item;
  }

  async getChildren(element?: TreeNode): Promise<TreeNode[]> {
    if (!this.currentBranch) {
      return [];
    }

    if (!element) {
      return this.getRootNodes();
    }

    if (element.contextValue === "pipeline" && element.pipeline) {
      return this.getRunNodes(element);
    }

    if (element.contextValue === "run" && element.buildId) {
      return this.getTimelineRootNodes(element);
    }

    if (element.timelineNode && element.timelineNode.children.length > 0) {
      return element.timelineNode.children.map((child) =>
        this.nodeCache.getOrCreate(createTimelineNode(child, element.buildId!, element.org, element.project))
      );
    }

    return [];
  }

  private async getRootNodes(): Promise<TreeNode[]> {
    const nodes: TreeNode[] = [];
    for (const { service, context } of this.services.values()) {
      const pipelines = await service.getPipelines();
      for (const pipeline of pipelines) {
        const branchRef = `refs/heads/${this.currentBranch}`;
        const builds = await service.getBuilds(pipeline.id, branchRef);
        if (builds.length > 0) {
          nodes.push(
            this.nodeCache.getOrCreate(
              createPipelineNode(pipeline, context.org, context.project)
            )
          );
        }
      }
    }
    return nodes;
  }

  private async getRunNodes(element: TreeNode): Promise<TreeNode[]> {
    const key = `${element.org}/${element.project}`;
    const entry = this.services.get(key);
    if (!entry) {
      return [];
    }

    const branchRef = `refs/heads/${this.currentBranch}`;
    const builds = await entry.service.getBuilds(element.pipeline!.id, branchRef);
    return builds.map((build) => this.nodeCache.getOrCreate(createRunNode(build, element.org, element.project)));
  }

  private async getTimelineRootNodes(element: TreeNode): Promise<TreeNode[]> {
    // Use the run node's org/project to look up the correct service
    const key = `${element.org}/${element.project}`;
    const entry = this.services.get(key);
    if (!entry) {
      return [];
    }

    const tree = await entry.service.getTimeline(element.buildId!);
    if (tree.length === 0) {
      return [];
    }

    if (tree.length === 1 && tree[0].record.name === "__default") {
      return tree[0].children.map((child) =>
        this.nodeCache.getOrCreate(createTimelineNode(child, element.buildId!, element.org, element.project))
      );
    }
    return tree.map((node) =>
      this.nodeCache.getOrCreate(createTimelineNode(node, element.buildId!, element.org, element.project))
    );
  }

  dispose(): void {
    this._onDidChangeTreeData.dispose();
  }
}
```

- [ ] **Step 2: Verify build compiles**

Run: `npm run lint`
Expected: No type errors.

- [ ] **Step 3: Commit**

```bash
git add src/treeViews/currentBranchTreeDataProvider.ts
git commit -m "feat: add CurrentBranchTreeDataProvider filtered by active git branch"
```

---

## Task 10: ANSI Log Parser

**Files:**
- Create: `src/logs/logParser.ts`
- Create: `test/logs/logParser.test.ts`

- [ ] **Step 1: Write failing tests for ANSI parsing**

Create `test/logs/logParser.test.ts`:

```typescript
import { describe, it, expect } from "vitest";
import { parseAnsiLog, type LogLine, type AnsiSpan } from "../../src/logs/logParser";

describe("parseAnsiLog", () => {
  it("parses plain text lines", () => {
    const result = parseAnsiLog("line one\nline two\n");
    expect(result).toHaveLength(2);
    expect(result[0].spans).toEqual([{ text: "line one", style: undefined }]);
    expect(result[1].spans).toEqual([{ text: "line two", style: undefined }]);
  });

  it("parses ANSI color codes", () => {
    const result = parseAnsiLog("\x1b[32mgreen text\x1b[0m normal");
    expect(result[0].spans).toHaveLength(2);
    expect(result[0].spans[0].text).toBe("green text");
    expect(result[0].spans[0].style?.foreground).toBe(2);
    expect(result[0].spans[1].text).toBe(" normal");
    expect(result[0].spans[1].style).toBeUndefined();
  });

  it("parses bold ANSI codes", () => {
    const result = parseAnsiLog("\x1b[1;31mred bold\x1b[0m");
    expect(result[0].spans[0].style?.bold).toBe(true);
    expect(result[0].spans[0].style?.foreground).toBe(1);
  });

  it("detects group markers", () => {
    const result = parseAnsiLog("##[group]Section Start\nsome content\n##[endgroup]");
    expect(result[0].groupStart).toBe(true);
    expect(result[0].groupName).toBe("Section Start");
    expect(result[2].groupEnd).toBe(true);
  });

  it("handles empty input", () => {
    const result = parseAnsiLog("");
    expect(result).toHaveLength(0);
  });

  it("handles lines with only ANSI codes (no text)", () => {
    const result = parseAnsiLog("\x1b[0m");
    expect(result).toHaveLength(1);
    expect(result[0].spans).toEqual([]);
  });

  it("parses 8-bit color codes", () => {
    const result = parseAnsiLog("\x1b[38;5;214morange\x1b[0m");
    expect(result[0].spans[0].style?.foreground256).toBe(214);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run test/logs/logParser.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement ANSI log parser**

Create `src/logs/logParser.ts`:

```typescript
export interface AnsiStyle {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  foreground?: number;
  background?: number;
  foreground256?: number;
  background256?: number;
}

export interface AnsiSpan {
  text: string;
  style: AnsiStyle | undefined;
}

export interface LogLine {
  spans: AnsiSpan[];
  groupStart?: boolean;
  groupEnd?: boolean;
  groupName?: string;
  lineNumber: number;
}

const ANSI_REGEX = /\x1b\[([0-9;]*)m/g;
const GROUP_START_REGEX = /^##\[group\](.*)/;
const GROUP_END_REGEX = /^##\[endgroup\]/;

function parseStyle(codes: number[]): Partial<AnsiStyle> {
  const style: AnsiStyle = {};
  let i = 0;
  while (i < codes.length) {
    const code = codes[i];
    if (code === 0) {
      return {};
    } else if (code === 1) {
      style.bold = true;
    } else if (code === 3) {
      style.italic = true;
    } else if (code === 4) {
      style.underline = true;
    } else if (code >= 30 && code <= 37) {
      style.foreground = code - 30;
    } else if (code >= 40 && code <= 47) {
      style.background = code - 40;
    } else if (code === 38 && codes[i + 1] === 5) {
      style.foreground256 = codes[i + 2];
      i += 2;
    } else if (code === 48 && codes[i + 1] === 5) {
      style.background256 = codes[i + 2];
      i += 2;
    }
    i++;
  }
  return style;
}

function mergeStyle(current: AnsiStyle | undefined, update: Partial<AnsiStyle>): AnsiStyle | undefined {
  if (Object.keys(update).length === 0) {
    return undefined;
  }
  if (!current) {
    return { ...update } as AnsiStyle;
  }
  return { ...current, ...update };
}

function hasStyleProperties(style: AnsiStyle | undefined): boolean {
  if (!style) {
    return false;
  }
  return Object.keys(style).length > 0;
}

export function parseAnsiLog(raw: string): LogLine[] {
  if (!raw) {
    return [];
  }

  const lines = raw.endsWith("\n") ? raw.slice(0, -1).split("\n") : raw.split("\n");
  const result: LogLine[] = [];
  let currentStyle: AnsiStyle | undefined;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const logLine: LogLine = { spans: [], lineNumber: i + 1 };

    const groupStartMatch = line.match(GROUP_START_REGEX);
    if (groupStartMatch) {
      logLine.groupStart = true;
      logLine.groupName = groupStartMatch[1];
    }
    if (GROUP_END_REGEX.test(line)) {
      logLine.groupEnd = true;
    }

    let lastIndex = 0;
    ANSI_REGEX.lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = ANSI_REGEX.exec(line)) !== null) {
      if (match.index > lastIndex) {
        const text = line.slice(lastIndex, match.index);
        logLine.spans.push({
          text,
          style: hasStyleProperties(currentStyle) ? { ...currentStyle! } : undefined,
        });
      }

      const codes = match[1].split(";").filter(Boolean).map(Number);
      const styleUpdate = parseStyle(codes);
      currentStyle = mergeStyle(currentStyle, styleUpdate);

      lastIndex = match.index + match[0].length;
    }

    if (lastIndex < line.length) {
      logLine.spans.push({
        text: line.slice(lastIndex),
        style: hasStyleProperties(currentStyle) ? { ...currentStyle! } : undefined,
      });
    }

    result.push(logLine);
  }

  return result;
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run test/logs/logParser.test.ts`
Expected: All 7 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add src/logs/logParser.ts test/logs/
git commit -m "feat: add ANSI escape code parser for pipeline logs"
```

---

## Task 11: Log Content Provider and Decoration

**Files:**
- Create: `src/logs/logContentProvider.ts`
- Create: `src/logs/foldingProvider.ts`
- Create: `src/logs/symbolProvider.ts`
- Create: `src/logs/decorationProvider.ts`

- [ ] **Step 1: Implement LogContentProvider**

Create `src/logs/logContentProvider.ts`:

```typescript
import * as vscode from "vscode";
import type { PipelineService } from "../services/pipelineService";

export const LOG_URI_SCHEME = "azdo-pipeline-log";

export function encodeLogUri(org: string, project: string, buildId: number, logId: number): vscode.Uri {
  return vscode.Uri.parse(`${LOG_URI_SCHEME}://log/${encodeURIComponent(org)}/${encodeURIComponent(project)}/${buildId}/${logId}`);
}

export function decodeLogUri(uri: vscode.Uri): { org: string; project: string; buildId: number; logId: number } {
  const parts = uri.path.split("/").filter(Boolean);
  return {
    org: decodeURIComponent(parts[0]),
    project: decodeURIComponent(parts[1]),
    buildId: parseInt(parts[2], 10),
    logId: parseInt(parts[3], 10),
  };
}

export class LogContentProvider implements vscode.TextDocumentContentProvider {
  private readonly _onDidChange = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange = this._onDidChange.event;

  constructor(
    private readonly findService: (org: string, project: string) => PipelineService | undefined
  ) {}

  async provideTextDocumentContent(uri: vscode.Uri): Promise<string> {
    const { org, project, buildId, logId } = decodeLogUri(uri);
    const service = this.findService(org, project);
    if (!service) {
      return "Error: No pipeline service available.";
    }

    const content = await service.getLogContent(buildId, logId);
    if (!content) {
      return "Log not available.";
    }

    // Strip ANSI escape codes from text content — decorations are applied separately
    return content.replace(/\x1b\[[0-9;]*m/g, "");
  }

  dispose(): void {
    this._onDidChange.dispose();
  }
}
```

- [ ] **Step 2: Implement FoldingProvider**

Create `src/logs/foldingProvider.ts`:

```typescript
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
```

- [ ] **Step 3: Implement SymbolProvider**

Create `src/logs/symbolProvider.ts`:

```typescript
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
```

- [ ] **Step 4: Implement DecorationProvider**

Create `src/logs/decorationProvider.ts`:

```typescript
import * as vscode from "vscode";
import { parseAnsiLog, type AnsiStyle } from "./logParser";

const ANSI_COLORS = [
  "#1e1e1e", "#cd3131", "#0dbc79", "#e5e510",
  "#2472c8", "#bc3fbc", "#11a8cd", "#e5e5e5",
];

const decorationTypeCache = new Map<string, vscode.TextEditorDecorationType>();

function getColor(style: AnsiStyle): string | undefined {
  if (style.foreground256 !== undefined) {
    return ansi256ToHex(style.foreground256);
  }
  if (style.foreground !== undefined) {
    return ANSI_COLORS[style.foreground];
  }
  return undefined;
}

function ansi256ToHex(code: number): string {
  if (code < 8) {
    return ANSI_COLORS[code];
  }
  if (code < 16) {
    const bright = [
      "#666666", "#f14c4c", "#23d18b", "#f5f543",
      "#3b8eea", "#d670d6", "#29b8db", "#ffffff",
    ];
    return bright[code - 8];
  }
  if (code < 232) {
    const index = code - 16;
    const r = Math.floor(index / 36);
    const g = Math.floor((index % 36) / 6);
    const b = index % 6;
    const toHex = (v: number) => (v === 0 ? 0 : 55 + v * 40).toString(16).padStart(2, "0");
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
  }
  const gray = 8 + (code - 232) * 10;
  const hex = gray.toString(16).padStart(2, "0");
  return `#${hex}${hex}${hex}`;
}

function styleKey(style: AnsiStyle): string {
  return JSON.stringify(style);
}

function getDecorationType(style: AnsiStyle): vscode.TextEditorDecorationType {
  const key = styleKey(style);
  let dt = decorationTypeCache.get(key);
  if (dt) {
    return dt;
  }

  const options: vscode.DecorationRenderOptions = {};
  const color = getColor(style);
  if (color) {
    options.color = color;
  }
  if (style.bold) {
    options.fontWeight = "bold";
  }
  if (style.italic) {
    options.fontStyle = "italic";
  }
  if (style.underline) {
    options.textDecoration = "underline";
  }

  dt = vscode.window.createTextEditorDecorationType(options);
  decorationTypeCache.set(key, dt);
  return dt;
}

/**
 * Apply ANSI color decorations to a log document.
 *
 * The raw log content (with ANSI codes) must be fetched separately from the
 * rawLogCache. The document text has ANSI codes stripped (by LogContentProvider),
 * so character offsets from the parsed spans map directly to document positions.
 */
export function applyLogDecorations(editor: vscode.TextEditor, rawLog: string): void {
  const document = editor.document;
  const parsed = parseAnsiLog(rawLog);

  const rangesByStyle = new Map<string, { type: vscode.TextEditorDecorationType; ranges: vscode.Range[] }>();

  for (const logLine of parsed) {
    const docLine = logLine.lineNumber - 1;
    if (docLine >= document.lineCount) {
      continue;
    }

    let charOffset = 0;
    for (const span of logLine.spans) {
      if (span.style) {
        const key = styleKey(span.style);
        if (!rangesByStyle.has(key)) {
          rangesByStyle.set(key, { type: getDecorationType(span.style), ranges: [] });
        }
        rangesByStyle.get(key)!.ranges.push(
          new vscode.Range(docLine, charOffset, docLine, charOffset + span.text.length)
        );
      }
      charOffset += span.text.length;
    }
  }

  for (const { type, ranges } of rangesByStyle.values()) {
    editor.setDecorations(type, ranges);
  }
}

export function disposeDecorationCache(): void {
  for (const dt of decorationTypeCache.values()) {
    dt.dispose();
  }
  decorationTypeCache.clear();
}
```

- [ ] **Step 5: Verify build compiles**

Run: `npm run lint`
Expected: No type errors.

- [ ] **Step 6: Commit**

```bash
git add src/logs/
git commit -m "feat: add log content provider with ANSI colors, folding, and symbols"
```

---

## Task 12: Extension Entry Point (Wire Everything Together)

**Files:**
- Modify: `src/extension.ts`

- [ ] **Step 1: Implement full extension activation**

Replace `src/extension.ts` with the full implementation that wires auth, git detection, tree views, log providers, and commands together. See spec for the complete Git extension API typings, service initialization flow, and command registrations.

Key wiring:
- `activate()`: Initialize auth, detect AzDO repos from git remotes, create `AzdoClient` and `PipelineService` per org/project, register tree data providers, log content provider, folding/symbol/decoration providers, and commands
- `detectAzdoRepos()`: Use `vscode.extensions.getExtension("vscode.git")` to iterate workspace repos and parse remotes via `parseAzdoRemoteUrl`
- `initializeServices()`: Create services map, register tree views, set up branch change listeners, start polling
- Commands: `sign-in`, `refresh`, `open-in-browser`, `open-log`
- Context flags: `azdo-pipelines.signed-in`, `azdo-pipelines.has-repos`

```typescript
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

    const repos2 = detectAzdoRepos();
    if (repos2.length > 0) {
      currentBranchTree.setBranch(repos2[0].repo.state.HEAD?.name);
    }

    for (const { service } of services.values()) {
      await service.getPipelines().catch(() => {});
    }

    for (const { service } of services.values()) {
      service.startPolling(new Set());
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
```

- [ ] **Step 2: Verify build compiles**

Run: `npm run build && npm run lint`
Expected: Clean build and no type errors.

- [ ] **Step 3: Commit**

```bash
git add src/extension.ts
git commit -m "feat: wire up extension entry point with auth, git, tree views, and log viewing"
```

---

## Task 13: Manual Integration Test

**Files:** None (testing existing code)

- [ ] **Step 1: Build and run unit tests**

Run:
```bash
npm run build && npm test
```
Expected: Build succeeds, all tests pass.

- [ ] **Step 2: Test in VS Code**

Press F5 in VS Code (or run the extension in debug mode):
1. Open a workspace with a git repo cloned from Azure DevOps
2. Verify the "Azure Pipelines" icon appears in the Activity Bar
3. Click it — should prompt to sign in with Microsoft account
4. After sign-in — should show pipeline list in the tree view
5. Expand a pipeline — should show recent runs with status icons
6. Expand a run — should show stages/jobs/tasks hierarchy
7. Click a task with a log — should open log content in editor tab
8. Switch git branches — Current Branch view should update
9. Verify in-progress runs show spinning icons that update

- [ ] **Step 3: Fix any issues found during manual testing**

Address any bugs found in step 2.

- [ ] **Step 4: Final commit**

```bash
git add -A
git commit -m "fix: address issues found during integration testing"
```

---

## Task 14: Package and Finalize

**Files:**
- Modify: `package.json` (if needed)

- [ ] **Step 1: Verify packaging works**

Run:
```bash
npx vsce package --no-dependencies
```
Expected: `.vsix` file created in project root.

- [ ] **Step 2: Test installing from .vsix**

In VS Code: Extensions > Install from VSIX... > select the generated `.vsix` file. Verify the extension activates and works.

- [ ] **Step 3: Commit any final changes**

```bash
git add -A
git commit -m "chore: finalize extension packaging"
```
