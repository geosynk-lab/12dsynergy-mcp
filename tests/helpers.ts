import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { SynergyHttp } from "../src/client/http.js";
import type { Config } from "../src/config.js";
import { registerTools } from "../src/tools/register.js";

export const TEST_URL = "https://synergy.example.com";
export const TEST_TOKEN = "test-token-value";
export const TEST_SERVER_GUID = "11111111-2222-3333-4444-555555555555";

export interface RecordedCall {
  method: string;
  url: URL;
  headers: Record<string, string>;
  body: unknown;
  /** For multipart uploads: the parsed `model` field and the uploaded file. */
  form?: { model: Record<string, unknown>; fileName: string; fileText: string };
}

type Reply = { status?: number; json?: unknown; text?: string };

/** A fetch stand-in: answers by "METHOD /path" and records every call. */
export function fakeFetch(routes: Record<string, Reply>) {
  const calls: RecordedCall[] = [];
  const fetchFn = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    const call: RecordedCall = {
      method,
      url,
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    };
    if (init?.body instanceof FormData) {
      const file = init.body.get("file") as File;
      call.form = {
        model: JSON.parse(init.body.get("model") as string) as Record<string, unknown>,
        fileName: file.name,
        fileText: await file.text(),
      };
    }
    calls.push(call);
    const reply = routes[`${method} ${url.pathname}`] ?? { status: 404, json: { Message: "No route" } };
    const body = reply.text ?? JSON.stringify(reply.json ?? null);
    return new Response(body, { status: reply.status ?? 200 });
  }) as typeof fetch;
  return { fetchFn, calls };
}

export function testHttp(routes: Record<string, Reply>) {
  const { fetchFn, calls } = fakeFetch(routes);
  // A GET with a body cannot go through fetch, so the client takes a separate sender; here both are recorded alike.
  const bodyGet = (url: URL, headers: Record<string, string>, body: string) =>
    fetchFn(url, { method: "GET", headers, body });
  return { http: new SynergyHttp({ url: TEST_URL, token: TEST_TOKEN }, fetchFn, bodyGet), calls };
}

/** Starts the MCP server in memory and returns a connected client. */
export async function connectTestClient(routes: Record<string, Reply>, overrides: Partial<Config> = {}) {
  const { http, calls } = testHttp({
    "GET /api/server/getServerId": { json: { id: 1, guid: TEST_SERVER_GUID } },
    ...routes,
  });
  const config: Config = {
    url: TEST_URL,
    token: TEST_TOKEN,
    allowModify: false,
    downloadDir: "/tmp/unused",
    uploadDir: undefined,
    ...overrides,
  };
  const server = new McpServer({ name: "test", version: "0.0.0" });
  registerTools(server, http, config);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test-client", version: "0.0.0" });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  async function call(name: string, args: Record<string, unknown> = {}) {
    const result = await client.callTool({ name, arguments: args });
    const text = (result.content as { type: string; text: string }[])[0]?.text ?? "";
    return { isError: result.isError === true, text, data: result.isError ? undefined : JSON.parse(text) };
  }
  return { client, call, calls };
}

export const id = (value: string) => ({ IDString: value });

export function page<T>(items: T[], totalRows = items.length, pageNumber = 1, pageSize = 25) {
  return {
    PageNumber: pageNumber,
    PageSize: pageSize,
    TotalRows: totalRows,
    TotalPages: Math.max(1, Math.ceil(totalRows / pageSize)),
    Result: items,
  };
}
