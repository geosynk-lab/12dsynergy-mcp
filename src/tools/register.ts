import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { SynergyHttp } from "../client/http.js";
import type { Config } from "../config.js";
import { registerFolderTools } from "./read/folders.js";
import { registerJobTools } from "./read/jobs.js";
import { registerServerInfo } from "./read/serverInfo.js";

export function registerTools(server: McpServer, http: SynergyHttp, config: Config): void {
  registerServerInfo(server, http, { url: config.url, allowModify: config.allowModify });
  registerJobTools(server, http);
  registerFolderTools(server, http);
  // Modify tools (phase 2) are registered here, and only when config.allowModify is true.
}
