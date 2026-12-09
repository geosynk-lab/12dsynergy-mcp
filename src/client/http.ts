import type { Config } from "../config.js";

export class SynergyApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

type Method = "GET" | "POST" | "DELETE";

export type Query = Record<string, string | number | boolean | undefined>;

const TIMEOUT_MS = 30_000;

/** The one place that talks HTTP to the 12d Synergy server. */
export class SynergyHttp {
  constructor(
    private readonly config: Pick<Config, "url" | "token">,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  get<T>(path: string, query?: Query): Promise<T> {
    return this.json<T>("GET", path, query);
  }

  post<T>(path: string, body?: unknown, query?: Query): Promise<T> {
    return this.json<T>("POST", path, query, body);
  }

  delete<T>(path: string, query?: Query): Promise<T> {
    return this.json<T>("DELETE", path, query);
  }

  /** Posts a multipart form, for uploads. */
  async postForm<T>(path: string, form: FormData, timeoutMs: number): Promise<T> {
    const response = await this.raw("POST", path, undefined, form, timeoutMs);
    const text = await response.text();
    return (text ? JSON.parse(text) : null) as T;
  }

  /** Sends a request and returns the raw response, for downloads. */
  async raw(
    method: Method,
    path: string,
    query?: Query,
    body?: unknown,
    timeoutMs: number = TIMEOUT_MS,
  ): Promise<Response> {
    const url = new URL(this.config.url + path);
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }
    const headers: Record<string, string> = { Authorization: `Bearer ${this.config.token}` };
    const init: RequestInit = { method, headers, signal: AbortSignal.timeout(timeoutMs) };
    if (body instanceof FormData) {
      init.body = body; // fetch sets the multipart content type and boundary itself
    } else if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(body);
    }

    let response: Response;
    try {
      response = await this.fetchFn(url, init);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new SynergyApiError(0, `Could not reach the 12d Synergy server at ${url.origin}: ${reason}`);
    }
    if (!response.ok) throw new SynergyApiError(response.status, await describeFailure(response));
    return response;
  }

  private async json<T>(method: Method, path: string, query?: Query, body?: unknown): Promise<T> {
    const response = await this.raw(method, path, query, body);
    const text = await response.text();
    return (text ? JSON.parse(text) : null) as T;
  }
}

async function describeFailure(response: Response): Promise<string> {
  const serverMessage = await readServerMessage(response);
  switch (response.status) {
    case 401:
      return "The 12d Synergy server rejected the token (401). It may be wrong or expired; create a new personal access token.";
    case 403:
      return "Your 12d Synergy account does not have permission for this (403).";
    case 404:
      return "Not found on the 12d Synergy server (404). Check the ID.";
    default:
      return `12d Synergy server error (${response.status})${serverMessage ? `: ${serverMessage}` : ""}`;
  }
}

async function readServerMessage(response: Response): Promise<string> {
  const text = await response.text().catch(() => "");
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed && typeof parsed === "object" && "Message" in parsed && typeof parsed.Message === "string") {
      return parsed.Message;
    }
  } catch {
    // not JSON; fall through to the raw text
  }
  return text.slice(0, 300);
}
