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
