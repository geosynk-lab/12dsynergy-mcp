import type { SynergyHttp } from "./http.js";

export const MINIMUM_MAJOR_VERSION = 5;

export interface ServerInfo {
  version: string;
  majorVersion: number;
}

export async function getServerInfo(http: SynergyHttp): Promise<ServerInfo> {
  const version = await http.get<string>("/api/server/getVersion");
  return { version, majorVersion: Number.parseInt(String(version).split(".")[0] ?? "", 10) };
}

/** Throws a plain-language error when the server is too old for this MCP server. */
export function assertSupportedVersion(info: ServerInfo): void {
  if (!Number.isFinite(info.majorVersion) || info.majorVersion < MINIMUM_MAJOR_VERSION) {
    throw new Error(
      `12d Synergy server version ${info.version} is not supported. Version ${MINIMUM_MAJOR_VERSION} or later is required.`,
    );
  }
}
