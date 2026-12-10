import os from "node:os";
import path from "node:path";

export interface Config {
  /** Server root without a trailing slash, e.g. https://example.12dsynergycloud.com */
  readonly url: string;
  readonly token: string;
  readonly allowModify: boolean;
  readonly downloadDir: string;
  /** When set, only files inside this folder may be uploaded. */
  readonly uploadDir: string | undefined;
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export class ConfigError extends Error {}

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const rawUrl = env["SYNERGY_URL"]?.trim();
  const token = env["SYNERGY_TOKEN"]?.trim();
  if (!rawUrl) throw new ConfigError("SYNERGY_URL is not set. Set it to the root address of your 12d Synergy server.");
  if (!token) throw new ConfigError("SYNERGY_TOKEN is not set. Set it to a 12d Synergy personal access token.");

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new ConfigError(`SYNERGY_URL is not a valid URL: ${rawUrl}`);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new ConfigError("SYNERGY_URL must start with https:// or http://");
  }
  // Over plain http the token travels unencrypted, so it has to be asked for, except on this machine.
  const allowHttp = env["SYNERGY_ALLOW_HTTP"]?.trim().toLowerCase() === "true";
  if (parsed.protocol === "http:" && !allowHttp && !LOCAL_HOSTS.has(parsed.hostname)) {
    throw new ConfigError(
      "SYNERGY_URL uses http://, which would send your token unencrypted. Use https://, or set SYNERGY_ALLOW_HTTP=true if this server really has no https.",
    );
  }

  const downloadDir = env["SYNERGY_DOWNLOAD_DIR"]?.trim() || path.join(os.homedir(), "12dsynergy-downloads");
  return {
    url: parsed.origin + parsed.pathname.replace(/\/+$/, ""),
    token,
    allowModify: env["SYNERGY_ALLOW_MODIFY"]?.trim().toLowerCase() === "true",
    downloadDir: path.resolve(downloadDir),
    uploadDir: env["SYNERGY_UPLOAD_DIR"]?.trim() ? path.resolve(env["SYNERGY_UPLOAD_DIR"].trim()) : undefined,
  };
}
