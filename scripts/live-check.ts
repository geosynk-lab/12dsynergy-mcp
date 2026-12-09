/**
 * Read-only check against a real 12d Synergy server.
 * Starts the built server exactly as an MCP client would and calls each read tool once.
 * Usage: pnpm build && pnpm live-check [job-id]
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const env = { ...process.env, SYNERGY_ALLOW_MODIFY: "false" } as Record<string, string>;
const client = new Client({ name: "live-check", version: "0.0.0" });
await client.connect(new StdioClientTransport({ command: "node", args: ["dist/index.js"], env }));

interface Listing {
  id: string;
}
interface LiveResult {
  version: string;
  modify_tools_enabled: boolean;
  total_items: number;
  next_page: number | null;
  items: Listing[];
  sub_jobs: Listing[];
  folders: Listing[];
  sub_folders: Listing[];
  files: { total_items: number };
}

async function call(name: string, args: Record<string, unknown> = {}): Promise<LiveResult> {
  const result = await client.callTool({ name, arguments: args });
  const text = (result.content as { text: string }[])[0]?.text ?? "";
  if (result.isError) throw new Error(`${name} failed: ${text}`);
  return JSON.parse(text) as LiveResult;
}

const { tools } = await client.listTools();
console.log(`tools: ${tools.map((tool) => tool.name).join(", ")}`);

const info = await call("synergy_server_info");
console.log(`server_info: version ${info.version}, modify tools ${info.modify_tools_enabled ? "ON" : "off"}`);

const jobs = await call("synergy_search_jobs", { page_size: 3 });
console.log(`search_jobs: ${jobs.total_items} jobs, ${jobs.items.length} returned, next page ${jobs.next_page}`);

const jobId = process.argv[2] ?? jobs.items[0]?.id;
const items = await call("synergy_list_job_items", { job_id: jobId });
console.log(`list_job_items(${jobId}): ${items.sub_jobs.length} sub-jobs, ${items.folders.length} folders`);

const folderId = items.folders[0]?.id;
if (folderId) {
  const folder = await call("synergy_list_folder", { folder_id: folderId, page_size: 5 });
  console.log(
    `list_folder(${folderId}): ${folder.sub_folders.length} sub-folders, ${folder.files.total_items} files, keys ${Object.keys(folder.sub_folders[0] ?? {}).join("/")}`,
  );
}

await client.close();
console.log("live check passed");
