import { describe, it, expect, vi } from "vitest";

// Mock the 'vscode' module before importing any source file that depends on it.
// The real vscode module is only available inside the VS Code extension host at
// runtime.  We provide a minimal stub that covers exactly what logContentProvider
// uses at module load and test time.
vi.mock("vscode", () => ({
  Uri: {
    // Reproduce the path-extraction behaviour of a real vscode.Uri:
    // given "azdo-pipeline-log://log/org/project/buildId/logId" the `.path`
    // property should be "/org/project/buildId/logId".
    parse: (str: string) => {
      const match = str.match(/^[^:]+:\/\/[^/]+(\/.*)/);
      return { path: match?.[1] ?? "" };
    },
  },
  EventEmitter: class {
    event = undefined;
    fire() {}
    dispose() {}
  },
}));

import {
  encodeLogUri,
  decodeLogUri,
  LOG_URI_SCHEME,
} from "../../src/logs/logContentProvider";
import type * as vscode from "vscode";

describe("LOG_URI_SCHEME", () => {
  it("equals 'azdo-pipeline-log'", () => {
    expect(LOG_URI_SCHEME).toBe("azdo-pipeline-log");
  });
});

describe("encodeLogUri", () => {
  it("creates a URI whose path encodes org, project, buildId and logId", () => {
    const uri = encodeLogUri("myorg", "myproject", 100, 5);
    expect(uri.path).toBe("/myorg/myproject/100/5");
  });

  it("URL-encodes org and project that contain spaces", () => {
    const uri = encodeLogUri("my org", "my project", 42, 7);
    expect(uri.path).toBe("/my%20org/my%20project/42/7");
  });

  it("URL-encodes org and project with slash characters", () => {
    const uri = encodeLogUri("org/sub", "proj/sub", 1, 2);
    expect(uri.path).toBe("/org%2Fsub/proj%2Fsub/1/2");
  });
});

describe("decodeLogUri", () => {
  it("extracts org, project, buildId and logId from a simple path", () => {
    const uri = { path: "/myorg/myproject/100/5" } as vscode.Uri;
    expect(decodeLogUri(uri)).toEqual({
      org: "myorg",
      project: "myproject",
      buildId: 100,
      logId: 5,
    });
  });

  it("URL-decodes org and project segments", () => {
    const uri = { path: "/my%20org/my%20project/42/7" } as vscode.Uri;
    expect(decodeLogUri(uri)).toEqual({
      org: "my org",
      project: "my project",
      buildId: 42,
      logId: 7,
    });
  });

  it("throws on non-numeric buildId (WHX-006)", () => {
    const uri = { path: "/myorg/myproject/abc/5" } as vscode.Uri;
    expect(() => decodeLogUri(uri)).toThrow("Invalid log URI");
  });

  it("throws on non-numeric logId (WHX-006)", () => {
    const uri = { path: "/myorg/myproject/100/xyz" } as vscode.Uri;
    expect(() => decodeLogUri(uri)).toThrow("Invalid log URI");
  });

  it("throws on missing path segments (WHX-006)", () => {
    const uri = { path: "/myorg" } as vscode.Uri;
    expect(() => decodeLogUri(uri)).toThrow("Invalid log URI");
  });
});

describe("encodeLogUri / decodeLogUri round-trip", () => {
  it("preserves plain org and project names", () => {
    const uri = encodeLogUri("myorg", "myproject", 100, 5);
    expect(decodeLogUri(uri)).toEqual({
      org: "myorg",
      project: "myproject",
      buildId: 100,
      logId: 5,
    });
  });

  it("preserves org and project names with special characters", () => {
    const uri = encodeLogUri("my org", "my project", 42, 7);
    expect(decodeLogUri(uri)).toEqual({
      org: "my org",
      project: "my project",
      buildId: 42,
      logId: 7,
    });
  });
});
