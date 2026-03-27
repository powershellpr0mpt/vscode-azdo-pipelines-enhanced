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
  private rateLimitRemaining: number | undefined;
  private rateLimitReset: number | undefined;
  private retryAfterUntil: number | undefined;

  constructor(
    org: string,
    private readonly getToken: () => Promise<string>,
    private readonly fetchFn: FetchFn = globalThis.fetch
  ) {
    this.baseUrl = `https://dev.azure.com/${encodeURIComponent(org)}/`;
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

    const response = await this.fetchFn(url, { headers });
    this.readRateLimitHeaders(response);

    if (response.status === 304) {
      return undefined;
    }

    if (response.status === 429) {
      console.warn(`[AzDO] Rate limited on GET ${url}, backing off`);
      if (!this.retryAfterUntil) {
        this.retryAfterUntil = Date.now() + 30_000;
      }
      return undefined;
    }

    if (!response.ok) {
      const body = await response.text();
      console.error(`[AzDO] GET ${url} → ${response.status} ${response.statusText}\n${body}`);
      throw new AzdoApiError(response.status, response.statusText, body);
    }

    const etag = response.headers.get("ETag");
    if (etag) {
      this.etagCache.set(url, etag);
    }

    return (await response.json()) as T;
  }

  async post<T>(path: string, body: unknown): Promise<T> {
    const url = this.baseUrl + path;
    const token = await this.getToken();

    const response = await this.fetchFn(url, {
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
      console.error(`[AzDO] POST ${url} → ${response.status} ${response.statusText}\n${text}`);
      throw new AzdoApiError(response.status, response.statusText, text);
    }

    return (await response.json()) as T;
  }

  async patch<T>(path: string, body: unknown): Promise<T> {
    const url = this.baseUrl + path;
    const token = await this.getToken();

    const response = await this.fetchFn(url, {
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
      console.error(`[AzDO] PATCH ${url} → ${response.status} ${response.statusText}\n${text}`);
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

    const response = await this.fetchFn(url, { headers });
    this.readRateLimitHeaders(response);

    if (response.status === 304) {
      return undefined;
    }

    if (!response.ok) {
      const body = await response.text();
      console.error(`[AzDO] GET ${url} → ${response.status} ${response.statusText}\n${body}`);
      throw new AzdoApiError(response.status, response.statusText, body);
    }

    return await response.text();
  }
}
