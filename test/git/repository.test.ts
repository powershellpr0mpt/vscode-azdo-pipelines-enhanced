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
