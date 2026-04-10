import { log } from "../log";

function truncate(text: string, max: number = 500): string {
  return text.length > max ? text.slice(0, max) + "..." : text;
}

export class AzdoApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly statusText: string,
    public readonly body: string
  ) {
    super(`AzDO API error: ${status} ${statusText}`);
    this.name = "AzdoApiError";
    // Truncate stored body to prevent large error payloads from persisting (WHX-002)
    this.body = truncate(body);
  }
}

type FetchFn = typeof globalThis.fetch;

export class AzdoClient {
  private readonly baseUrl: string;
  private static readonly ETAG_CACHE_MAX = 200;
  private readonly etagCache = new Map<string, string>();
  private rateLimitRemaining: number | undefined;
  private rateLimitReset: number | undefined;
  private retryAfterUntil: number | undefined;

  private static readonly REQUEST_TIMEOUT_MS = 30_000;

  constructor(
    org: string,
    private readonly getToken: () => Promise<string>,
    private readonly fetchFn: FetchFn = globalThis.fetch,
    private readonly onAuthFailure?: () => void
  ) {
    this.baseUrl = `https://dev.azure.com/${encodeURIComponent(org)}/`;
  }

  private fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), AzdoClient.REQUEST_TIMEOUT_MS);
    return this.fetchFn(url, { ...init, signal: controller.signal }).finally(() => clearTimeout(timeoutId));
  }

  isThrottled(): boolean {
    if (this.retryAfterUntil && Date.now() < this.retryAfterUntil) {
      return true;
    }
    if (this.rateLimitRemaining !== undefined && this.rateLimitRemaining < 10) {
      return true;
    }
    return false;
  }

  private readRateLimitHeaders(response: Response): void {
    const remaining = response.headers.get("X-RateLimit-Remaining");
    if (remaining) {
      this.rateLimitRemaining = parseInt(remaining, 10);
    }
    const reset = response.headers.get("X-RateLimit-Reset");
    if (reset) {
      this.rateLimitReset = parseInt(reset, 10) * 1000;
    }
    const retryAfter = response.headers.get("Retry-After");
    if (retryAfter) {
      this.retryAfterUntil = Date.now() + parseInt(retryAfter, 10) * 1000;
    }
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

    const response = await this.fetchWithTimeout(url, { headers });
    this.readRateLimitHeaders(response);

    if (response.status === 304) {
      return undefined;
    }

    if (response.status === 429) {
      log().warn(`Rate limited on GET ${url}, backing off`);
      if (!this.retryAfterUntil) {
        this.retryAfterUntil = Date.now() + 30_000;
      }
      return undefined;
    }

    if (response.status === 401 && this.onAuthFailure) {
      this.onAuthFailure();
    }

    if (!response.ok) {
      const body = await response.text();
      log().error(`GET ${url} → ${response.status} ${response.statusText}\n${truncate(body)}`);
      throw new AzdoApiError(response.status, response.statusText, body);
    }

    const etag = response.headers.get("ETag");
    if (etag) {
      if (this.etagCache.size >= AzdoClient.ETAG_CACHE_MAX) {
        const oldest = this.etagCache.keys().next().value;
        if (oldest !== undefined) { this.etagCache.delete(oldest); }
      }
      this.etagCache.set(url, etag);
    }

    return (await response.json()) as T;
  }

  async post<T>(path: string, body: unknown): Promise<T> {
    const url = this.baseUrl + path;
    const token = await this.getToken();

    const response = await this.fetchWithTimeout(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    this.readRateLimitHeaders(response);

    if (!response.ok) {
      const text = await response.text();
      log().error(`POST ${url} → ${response.status} ${response.statusText}\n${truncate(text)}`);
      throw new AzdoApiError(response.status, response.statusText, text);
    }

    return (await response.json()) as T;
  }

  async patch<T>(path: string, body: unknown): Promise<T> {
    const url = this.baseUrl + path;
    const token = await this.getToken();

    const response = await this.fetchWithTimeout(url, {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    this.readRateLimitHeaders(response);

    if (!response.ok) {
      const text = await response.text();
      log().error(`PATCH ${url} → ${response.status} ${response.statusText}\n${truncate(text)}`);
      throw new AzdoApiError(response.status, response.statusText, text);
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

    const response = await this.fetchWithTimeout(url, { headers });
    this.readRateLimitHeaders(response);

    if (response.status === 304) {
      return undefined;
    }

    if (!response.ok) {
      const body = await response.text();
      log().error(`GET ${url} → ${response.status} ${response.statusText}\n${truncate(body)}`);
      throw new AzdoApiError(response.status, response.statusText, body);
    }

    return await response.text();
  }
}
