import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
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

/** Sends a GET that carries a JSON body. `fetch` refuses to, so this goes through Node's own HTTP client. */
export type BodyGet = (url: URL, headers: Record<string, string>, body: string, timeoutMs: number) => Promise<Response>;

const nodeBodyGet: BodyGet = (url, headers, body, timeoutMs) =>
  new Promise<Response>((resolve, reject) => {
    const send = url.protocol === "http:" ? httpRequest : httpsRequest;
    const request = send(
      url,
      { method: "GET", headers: { ...headers, "Content-Length": Buffer.byteLength(body) }, timeout: timeoutMs },
      (reply) => {
        const chunks: Buffer[] = [];
        reply.on("data", (chunk: Buffer) => chunks.push(chunk));
        reply.on("end", () => resolve(new Response(Buffer.concat(chunks), { status: reply.statusCode ?? 500 })));
        reply.on("error", reject);
      },
    );
    request.on("timeout", () => request.destroy(new Error("The request timed out.")));
    request.on("error", reject);
    request.end(body);
  });

/** The one place that talks HTTP to the 12d Synergy server. */
export class SynergyHttp {
  constructor(
    private readonly config: Pick<Config, "url" | "token">,
    private readonly fetchFn: typeof fetch = fetch,
    private readonly bodyGet: BodyGet = nodeBodyGet,
  ) {}

  /** A GET whose parameters travel as a JSON body, which a few 12d Synergy routes require. */
  async getWithBody<T>(path: string, body: unknown, timeoutMs: number = TIMEOUT_MS): Promise<T> {
    const url = new URL(this.config.url + path);
    const headers = { Authorization: `Bearer ${this.config.token}`, "Content-Type": "application/json" };
    const response = await this.checked(url, () => this.bodyGet(url, headers, JSON.stringify(body), timeoutMs));
    const text = await response.text();
    return (text ? JSON.parse(text) : null) as T;
  }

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

    return this.checked(url, () => this.fetchFn(url, init));
  }

  /** Turns a network failure or an error status into a SynergyApiError. */
  private async checked(url: URL, send: () => Promise<Response>): Promise<Response> {
    let response: Response;
    try {
      response = await send();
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
