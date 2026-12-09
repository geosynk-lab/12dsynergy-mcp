import { describe, expect, it } from "vitest";
import { SynergyApiError, SynergyHttp } from "../src/client/http.js";
import { assertSupportedVersion, getServerInfo } from "../src/client/server.js";
import { TEST_TOKEN, TEST_URL, testHttp } from "./helpers.js";

describe("SynergyHttp", () => {
  it("sends the bearer token and query parameters", async () => {
    const { http, calls } = testHttp({ "GET /api/v1/thing": { json: { ok: true } } });
    await expect(http.get("/api/v1/thing", { page: 2, skip: undefined })).resolves.toEqual({ ok: true });
    expect(calls[0]?.headers["Authorization"]).toBe(`Bearer ${TEST_TOKEN}`);
    expect(calls[0]?.url.search).toBe("?page=2");
  });

  it("maps 401 to a message about the token, without leaking it", async () => {
    const { http } = testHttp({ "GET /x": { status: 401, json: { Message: "Authorization has been denied." } } });
    const error = await http.get("/x").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SynergyApiError);
    expect((error as SynergyApiError).status).toBe(401);
    expect((error as Error).message).toMatch(/expired/);
    expect((error as Error).message).not.toContain(TEST_TOKEN);
  });

  it("includes the server's message for other failures", async () => {
    const { http } = testHttp({ "POST /x": { status: 500, json: { Message: "Object reference not set." } } });
    await expect(http.post("/x", {})).rejects.toThrow("12d Synergy server error (500): Object reference not set.");
  });

  it("reports an unreachable server", async () => {
    const failing = (async () => {
      throw new Error("getaddrinfo ENOTFOUND");
    }) as unknown as typeof fetch;
    const http = new SynergyHttp({ url: TEST_URL, token: TEST_TOKEN }, failing);
    await expect(http.get("/x")).rejects.toThrow(
      /Could not reach the 12d Synergy server at https:\/\/synergy.example.com/,
    );
  });
});

describe("server version", () => {
  it("parses the version string", async () => {
    const { http } = testHttp({ "GET /api/server/getVersion": { json: "5.1.7.956" } });
    await expect(getServerInfo(http)).resolves.toEqual({ version: "5.1.7.956", majorVersion: 5 });
  });

  it("accepts version 5 and later, rejects older or unreadable versions", () => {
    expect(() => assertSupportedVersion({ version: "6.2.1.1", majorVersion: 6 })).not.toThrow();
    expect(() => assertSupportedVersion({ version: "4.9.0.1", majorVersion: 4 })).toThrow(
      /4\.9\.0\.1 is not supported/,
    );
    expect(() => assertSupportedVersion({ version: "?", majorVersion: Number.NaN })).toThrow(/not supported/);
  });
});
