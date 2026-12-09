/**
 * Read-only check against a real 12d Synergy server.
 * Starts the built server exactly as an MCP client would and calls each read tool once.
 * Usage: pnpm build && pnpm live-check [job-id]
 */
import { stat } from "node:fs/promises";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const env = { ...process.env, SYNERGY_ALLOW_MODIFY: "false" } as Record<string, string>;
const client = new Client({ name: "live-check", version: "0.0.0" });
await client.connect(new StdioClientTransport({ command: "node", args: ["dist/index.js"], env }));

interface Listing {
  id: string;
  name: string;
  values?: string[];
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
  standard: Listing[];
  custom: Listing[];
  attributes: unknown[];
  change_attributes: unknown[];
  latest_version: number;
  saved_to: string;
  total_sets: number;
  companies: unknown[];
}

async function call(name: string, args: Record<string, unknown> = {}): Promise<LiveResult> {
  const result = await client.callTool({ name, arguments: args }, undefined, { timeout: 240_000 });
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

// File search: a name search in one folder tree, then the same search with an attribute filter.
if (folderId) {
  const started = Date.now();
  const found = await call("synergy_search_files", { folder_id: folderId, file_name: "pdf", page_size: 3 });
  console.log(`search_files(folder ${folderId}, "pdf"): ${found.total_items} files in ${Date.now() - started} ms`);
  const filtered = await call("synergy_search_files", {
    folder_id: folderId,
    file_name: "pdf",
    page_size: 3,
    filters: [{ attribute: "Version", operator: ">", value: 1 }],
  });
  console.log(`search_files(+ Version > 1): ${filtered.total_items} files`);

  const fileId = found.items[0]?.id;
  if (fileId) {
    const file = await call("synergy_get_file", { file_id: fileId });
    const saved = await call("synergy_download_file", { file_id: fileId });
    const bytes = (await stat(saved.saved_to)).size;
    console.log(
      `get_file + download_file(${fileId}): v${file.latest_version}, ${bytes} bytes saved under ${path.dirname(path.dirname(saved.saved_to))}`,
    );
  }
}

// Phase 3 reads. Counts only: names here are the server owner's data.
const job = await call("synergy_get_job", { job_id: jobId });
console.log(`get_job(${jobId}): ${job.attributes.length} attributes`);

const weekAgo = new Date(Date.now() - 7 * 24 * 3600_000).toISOString();
const changedStarted = Date.now();
const changed = await call("synergy_list_changed_files", { job_id: jobId, since: weekAgo, page_size: 3 });
console.log(
  `list_changed_files(${jobId}, last 7 days): ${changed.total_items} files in ${Date.now() - changedStarted} ms`,
);
const changedFileId = changed.items[0]?.id;
if (changedFileId) {
  const history = await call("synergy_get_file_history", { file_id: changedFileId, page_size: 3 });
  console.log(`get_file_history(${changedFileId}): ${history.total_items} changes, ${history.items.length} returned`);
}

const contacts = await call("synergy_search_contacts", { text: "a", page_size: 3 });
console.log(`search_contacts("a"): ${contacts.total_items} contacts, ${contacts.items.length} returned`);
const contactId = contacts.items[0]?.id;
if (contactId) {
  const contact = await call("synergy_get_contact", { contact_id: contactId });
  console.log(
    `get_contact(${contactId}): ${contact.companies.length} companies, ${contact.attributes.length} attributes`,
  );
}

const issued = await call("synergy_list_issued_file_sets", { job_id: jobId });
console.log(`list_issued_file_sets(${jobId}): ${issued.total_sets} sets`);

const attributes = await call("synergy_list_file_search_attributes", { name: "" });
console.log(`list_file_search_attributes: ${attributes.standard.length} standard, ${attributes.custom.length} custom`);

// Custom attribute filter: try choice attributes until one finds files, then read attributes back from a file.
// Names and values are not printed, because they are the server owner's data.
const choiceAttributes = attributes.custom.filter((attribute) => attribute.values?.length).slice(0, 12);
let matchedFileId: string | undefined;
for (const [index, attribute] of choiceAttributes.entries()) {
  const matched = await call("synergy_search_files", {
    job_id: jobId,
    page_size: 1,
    filters: [{ attribute: attribute.name, value: attribute.values?.[0] }],
  });
  if (matched.total_items > 0) {
    console.log(`search_files(custom choice attribute #${index + 1} = its first value): ${matched.total_items} files`);
    matchedFileId = matched.items[0]?.id;
    break;
  }
}
if (matchedFileId) {
  const details = await call("synergy_get_file", { file_id: matchedFileId });
  console.log(
    `get_file(${matchedFileId}): ${details.attributes.length} attributes, ${details.change_attributes.length} change attributes`,
  );
} else {
  console.log(`search_files(custom choice attribute): no files matched in ${choiceAttributes.length} attributes tried`);
}

const tasksStarted = Date.now();
const tasks = await call("synergy_list_tasks", { job_id: jobId, page_size: 5 });
const again = Date.now();
await call("synergy_list_tasks", { job_id: jobId, page_size: 5, include_closed: true });
console.log(
  `list_tasks(${jobId}): ${tasks.total_items} open tasks in ${again - tasksStarted} ms; repeat call ${Date.now() - again} ms`,
);

await client.close();
console.log("live check passed");
