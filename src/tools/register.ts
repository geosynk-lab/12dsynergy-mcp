import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { SynergyHttp } from "../client/http.js";
import type { Config } from "../config.js";
import { registerModifyFileTools } from "./modify/files.js";
import { registerModifyFolderTools } from "./modify/folders.js";
import { registerModifyJobTools } from "./modify/jobs.js";
import { registerModifyTaskTools } from "./modify/tasks.js";
import { registerContactTools } from "./read/contacts.js";
import { registerFileTools } from "./read/files.js";
import { registerFolderTools } from "./read/folders.js";
import { registerIssuedFileTools } from "./read/issuedFiles.js";
import { registerJobTools } from "./read/jobs.js";
import { registerSearchTools } from "./read/search.js";
import { registerServerInfo } from "./read/serverInfo.js";
import { registerTaskTools } from "./read/tasks.js";

export function registerTools(server: McpServer, http: SynergyHttp, config: Config): void {
  registerServerInfo(server, http, { url: config.url, allowModify: config.allowModify });
  registerJobTools(server, http);
  registerFolderTools(server, http);
  registerFileTools(server, http, config.downloadDir);
  registerSearchTools(server, http);
  registerTaskTools(server, http);
  registerContactTools(server, http);
  registerIssuedFileTools(server, http, config.downloadDir);

  // Tools that change the 12d Synergy server exist only when the user has opted in.
  // When this is off they are never registered, so an MCP client cannot see or call them.
  if (!config.allowModify) return;
  registerModifyFileTools(server, http, config.uploadDir);
  registerModifyFolderTools(server, http);
  registerModifyTaskTools(server, http);
  registerModifyJobTools(server, http);
}
