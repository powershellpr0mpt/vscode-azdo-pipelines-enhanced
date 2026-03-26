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
