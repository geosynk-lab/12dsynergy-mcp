import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "../src/config.js";

const base = { SYNERGY_URL: "https://synergy.example.com/", SYNERGY_TOKEN: "abc" };

describe("loadConfig", () => {
  it("reads the URL and token and strips the trailing slash", () => {
    const config = loadConfig(base);
    expect(config.url).toBe("https://synergy.example.com");
    expect(config.token).toBe("abc");
  });

  it("is read-only unless SYNERGY_ALLOW_MODIFY is exactly true", () => {
    expect(loadConfig(base).allowModify).toBe(false);
    expect(loadConfig({ ...base, SYNERGY_ALLOW_MODIFY: "yes" }).allowModify).toBe(false);
    expect(loadConfig({ ...base, SYNERGY_ALLOW_MODIFY: "TRUE" }).allowModify).toBe(true);
  });

  it("explains which variable is missing", () => {
    expect(() => loadConfig({ SYNERGY_TOKEN: "abc" })).toThrow(/SYNERGY_URL is not set/);
    expect(() => loadConfig({ SYNERGY_URL: "https://x.example.com" })).toThrow(/SYNERGY_TOKEN is not set/);
  });

  it("rejects a URL that is not http or https", () => {
    expect(() => loadConfig({ ...base, SYNERGY_URL: "not a url" })).toThrow(ConfigError);
    expect(() => loadConfig({ ...base, SYNERGY_URL: "ftp://x.example.com" })).toThrow(ConfigError);
  });

  it("defaults the download folder and accepts an override", () => {
    expect(loadConfig(base).downloadDir).toMatch(/12dsynergy-downloads$/);
    expect(loadConfig({ ...base, SYNERGY_DOWNLOAD_DIR: "/data/out" }).downloadDir).toBe("/data/out");
  });
});
