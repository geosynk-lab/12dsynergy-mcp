import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { SynergyHttp } from "../../client/http.js";
import { getServerInfo } from "../../client/server.js";
import { toolResult } from "../result.js";

export function registerServerInfo(
  server: McpServer,
  http: SynergyHttp,
  context: { url: string; allowModify: boolean },
) {
  server.registerTool(
    "synergy_server_info",
    {
      title: "12d Synergy server info",
      description: "Confirms the connection to the 12d Synergy server and returns its version.",
      annotations: { readOnlyHint: true },
    },
    () =>
      toolResult(async () => ({
        url: context.url,
        version: (await getServerInfo(http)).version,
        modify_tools_enabled: context.allowModify,
      })),
  );
}
