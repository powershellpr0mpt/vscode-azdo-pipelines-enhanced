import { describe, it, expect, vi, beforeEach } from "vitest";
import { AzdoClient } from "../../src/api/azdo-client";

describe("AzdoClient", () => {
  let client: AzdoClient;
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockFetch = vi.fn();
    client = new AzdoClient("myorg", () => Promise.resolve("fake-token"), mockFetch);
  });

  // ── get() ──────────────────────────────────────────────────────────────────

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

  it("returns undefined and marks throttle on 429 Too Many Requests", async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 429,
      statusText: "Too Many Requests",
      headers: new Headers(),
    });

    const result = await client.get("myproject/_apis/pipelines?api-version=7.1");
    expect(result).toBeUndefined();
    expect(client.isThrottled()).toBe(true);
  });

  // ── post() ─────────────────────────────────────────────────────────────────

  describe("post", () => {
    it("sends a POST request with JSON body and auth header", async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        status: 201,
        headers: new Headers(),
        json: () => Promise.resolve({ id: 42 }),
      });

      const result = await client.post(
        "myproject/_apis/pipelines/1/runs?api-version=7.1",
        { branch: "main" }
      );

      expect(mockFetch).toHaveBeenCalledWith(
        "https://dev.azure.com/myorg/myproject/_apis/pipelines/1/runs?api-version=7.1",
        expect.objectContaining({
          method: "POST",
          headers: expect.objectContaining({
            Authorization: "Bearer fake-token",
            "Content-Type": "application/json",
          }),
          body: JSON.stringify({ branch: "main" }),
        })
      );
      expect(result).toEqual({ id: 42 });
    });

    it("throws on non-ok POST response", async () => {
      mockFetch.mockResolvedValue({
        ok: false,
        status: 403,
        statusText: "Forbidden",
        headers: new Headers(),
        text: () => Promise.resolve("Forbidden"),
      });

      await expect(
        client.post("myproject/_apis/pipelines/1/runs?api-version=7.1", {})
      ).rejects.toThrow("403");
    });
  });

  // ── patch() ────────────────────────────────────────────────────────────────

  describe("patch", () => {
    it("sends a PATCH request with JSON body and auth header", async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers(),
        json: () => Promise.resolve({ status: "cancelling" }),
      });

      const result = await client.patch(
        "myproject/_apis/build/builds/100?api-version=7.1",
        { status: "cancelling" }
      );

      expect(mockFetch).toHaveBeenCalledWith(
        "https://dev.azure.com/myorg/myproject/_apis/build/builds/100?api-version=7.1",
        expect.objectContaining({
          method: "PATCH",
          headers: expect.objectContaining({
            Authorization: "Bearer fake-token",
            "Content-Type": "application/json",
          }),
          body: JSON.stringify({ status: "cancelling" }),
        })
      );
      expect(result).toEqual({ status: "cancelling" });
    });

    it("throws on non-ok PATCH response", async () => {
      mockFetch.mockResolvedValue({
        ok: false,
        status: 409,
        statusText: "Conflict",
        headers: new Headers(),
        text: () => Promise.resolve("Conflict"),
      });

      await expect(
        client.patch("myproject/_apis/build/builds/100?api-version=7.1", {})
      ).rejects.toThrow("409");
    });
  });

  // ── getText() ──────────────────────────────────────────────────────────────

  describe("getText", () => {
    it("returns plain text content with Accept: text/plain", async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers(),
        text: () => Promise.resolve("log content here"),
      });

      const result = await client.getText(
        "myproject/_apis/build/builds/100/logs/5?api-version=7.1"
      );

      expect(result).toBe("log content here");
      expect(mockFetch).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          headers: expect.objectContaining({ Accept: "text/plain" }),
        })
      );
    });

    it("returns undefined on 304 Not Modified", async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        status: 304,
        headers: new Headers(),
        text: () => Promise.reject(new Error("should not read body")),
      });

      const result = await client.getText(
        "myproject/_apis/build/builds/100/logs/5?api-version=7.1"
      );
      expect(result).toBeUndefined();
    });

    it("throws on non-ok getText response", async () => {
      mockFetch.mockResolvedValue({
        ok: false,
        status: 404,
        statusText: "Not Found",
        headers: new Headers(),
        text: () => Promise.resolve("Not Found"),
      });

      await expect(
        client.getText("myproject/_apis/build/builds/100/logs/5?api-version=7.1")
      ).rejects.toThrow("404");
    });
  });

  // ── isThrottled() / rate-limit headers ────────────────────────────────────

  describe("isThrottled", () => {
    it("returns false when no rate-limit signals have been received", () => {
      expect(client.isThrottled()).toBe(false);
    });

    it("returns true after a 429 response sets retryAfterUntil", async () => {
      mockFetch.mockResolvedValue({
        ok: false,
        status: 429,
        statusText: "Too Many Requests",
        headers: new Headers(),
      });

      await client.get("myproject/_apis/pipelines?api-version=7.1");
      expect(client.isThrottled()).toBe(true);
    });

    it("returns true when Retry-After response header is present", async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers({ "Retry-After": "60" }),
        json: () => Promise.resolve({ value: [] }),
      });

      await client.get("myproject/_apis/pipelines?api-version=7.1");
      expect(client.isThrottled()).toBe(true);
    });

    it("returns true when X-RateLimit-Remaining drops below 10", async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers({ "X-RateLimit-Remaining": "5" }),
        json: () => Promise.resolve({ value: [] }),
      });

      await client.get("myproject/_apis/pipelines?api-version=7.1");
      expect(client.isThrottled()).toBe(true);
    });

    it("returns false when X-RateLimit-Remaining is 10 or above", async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers({ "X-RateLimit-Remaining": "10" }),
        json: () => Promise.resolve({ value: [] }),
      });

      await client.get("myproject/_apis/pipelines?api-version=7.1");
      expect(client.isThrottled()).toBe(false);
    });
  });

  // ── ETag cache eviction ─────────────────────────────────────────────────

  describe("ETag cache eviction", () => {
    it("evicts oldest ETag entry when cache exceeds max size", async () => {
      // AzdoClient.ETAG_CACHE_MAX is 200; push 201 unique URLs with ETags
      for (let i = 0; i <= 200; i++) {
        mockFetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          headers: new Headers({ ETag: `"etag-${i}"` }),
          json: () => Promise.resolve({ value: [] }),
        });
        await client.get(`myproject/_apis/path-${i}?api-version=7.1`);
      }

      // Request URL 0 again — its ETag should have been evicted,
      // so no If-None-Match header should be sent
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers(),
        json: () => Promise.resolve({ value: [] }),
      });
      await client.get("myproject/_apis/path-0?api-version=7.1");

      const lastCall = mockFetch.mock.calls[mockFetch.mock.calls.length - 1];
      expect(lastCall[1].headers["If-None-Match"]).toBeUndefined();
    });
  });
});
