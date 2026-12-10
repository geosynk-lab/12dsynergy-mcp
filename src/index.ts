import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { SynergyHttp } from "./client/http.js";
import { assertSupportedVersion, getServerInfo } from "./client/server.js";
import { loadConfig } from "./config.js";
import { registerTools } from "./tools/register.js";

/** Set by the build from package.json. */
declare const __PACKAGE_VERSION__: string;

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const http = new SynergyHttp(config);
  assertSupportedVersion(await getServerInfo(http));

  const server = new McpServer({ name: "12dsynergy-mcp", version: __PACKAGE_VERSION__ });
  registerTools(server, http, config);
  await server.connect(new StdioServerTransport());
}

main().catch((error: unknown) => {
  // stdout carries the MCP protocol, so messages for the user go to stderr.
  console.error(`12dsynergy-mcp: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
