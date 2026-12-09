/**
 * Check of the modify tools against a real 12d Synergy server. THIS WRITES TO THE SERVER.
 * Everything happens inside the one folder you name: it uploads a small text file there, versions it,
 * checks it out and in, deletes and restores it, and creates one sub-folder. The file is left deleted
 * (restorable); the sub-folder stays, because there is no tool that removes a folder.
 * Tasks are tried only when a job and a task type are named with --tasks, because a task belongs to a job, not to
 * a folder: one task is created and deleted again. --tasks-only skips the folder steps.
 * Usage: pnpm build && pnpm live-modify-check <folder-id> [--tasks <job-id> <task-type>] [--tasks-only]
 */
import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const folderId = process.argv[2];
if (!folderId || folderId.startsWith("-")) {
  console.error("Name the scratch folder: pnpm live-modify-check <folder-id> [--tasks <job-id> <task-type>]");
  process.exit(1);
}
const tasksFlag = process.argv.indexOf("--tasks");
const tasksJobId = tasksFlag > 0 ? process.argv[tasksFlag + 1] : undefined;
const taskType = tasksFlag > 0 ? process.argv[tasksFlag + 2] : undefined;
const tasksOnly = process.argv.includes("--tasks-only");

const env = { ...process.env, SYNERGY_ALLOW_MODIFY: "true" } as Record<string, string>;
const client = new Client({ name: "live-modify-check", version: "0.0.0" });
await client.connect(new StdioClientTransport({ command: "node", args: ["dist/index.js"], env }));

interface FileRow {
  id: string;
  name: string;
  latest_version: number;
  checked_out: boolean;
  state?: string;
}
interface FolderListing {
  sub_folders: { id: string; name: string }[];
  files: { total_items: number; items: FileRow[] };
}

async function call<T = Record<string, unknown>>(name: string, args: Record<string, unknown>): Promise<T> {
  const result = await client.callTool({ name, arguments: args }, undefined, { timeout: 240_000 });
  const text = (result.content as { text: string }[])[0]?.text ?? "";
  if (result.isError) throw new Error(text);
  return JSON.parse(text) as T;
}

let failures = 0;
/** Runs one step, prints its outcome, and lets the later steps run even when it fails. */
async function step<T>(label: string, run: () => Promise<T>): Promise<T | undefined> {
  try {
    const value = await run();
    console.log(`ok    ${label}${typeof value === "string" ? `: ${value}` : ""}`);
    return value;
  } catch (error) {
    failures += 1;
    console.log(`FAIL  ${label}: ${error instanceof Error ? error.message : String(error)}`);
    return undefined;
  }
}

const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15);
const fileName = `mcp-live-check-${stamp}.txt`;
const workDir = await mkdtemp(path.join(os.tmpdir(), "synergy-live-"));
const localPath = path.join(workDir, fileName);
const write = (text: string) => writeFile(localPath, `${text}\n`);

const findFile = async (includeDeleted = false) =>
  (
    await call<FolderListing>("synergy_list_folder", {
      folder_id: folderId,
      filter: fileName,
      include_deleted: includeDeleted,
    })
  ).files.items.find((file) => file.name === fileName);
const describe = (file: FileRow | undefined) =>
  file ? `v${file.latest_version}, checked out ${file.checked_out}, state ${file.state ?? "none"}` : "not listed";

if (!tasksOnly) {
  await step("list the scratch folder", async () => {
    const listing = await call<FolderListing>("synergy_list_folder", { folder_id: folderId });
    return `${listing.sub_folders.length} sub-folders, ${listing.files.total_items} files`;
  });

  await write("version 1");
  await step("upload a new file", async () => {
    await call("synergy_upload_file", { folder_id: folderId, local_path: localPath, description: "MCP live check" });
    return describe(await findFile());
  });
  const fileId = (await findFile())?.id;
  if (!fileId) {
    console.log("The uploaded file is not in the folder, so the file steps cannot run.");
  } else {
    console.log(`      file id ${fileId}`);
    await step("upload the same name again is refused", async () => {
      try {
        await call("synergy_upload_file", {
          folder_id: folderId,
          local_path: localPath,
          description: "MCP live check",
        });
      } catch (error) {
        return `refused with "${error instanceof Error ? error.message : String(error)}"`;
      }
      throw new Error(`the server accepted it; file is now ${describe(await findFile())}`);
    });
    await write("version 2");
    await step("upload the same name as a new version", async () => {
      await call("synergy_upload_file", {
        folder_id: folderId,
        local_path: localPath,
        description: "MCP live check: new version",
        new_version_if_exists: true,
      });
      return describe(await findFile());
    });
    await step("get the file", async () => describe(await call<FileRow>("synergy_get_file", { file_id: fileId })));
    await step("check out", async () => {
      await call("synergy_checkout_file", { file_id: fileId });
      return describe(await findFile());
    });
    await write("version 3");
    await step("check in", async () => {
      await call("synergy_checkin_file", { file_id: fileId, local_path: localPath, description: "MCP live check: in" });
      return describe(await findFile());
    });
    await step("check out, then cancel", async () => {
      await call("synergy_checkout_file", { file_id: fileId });
      const during = describe(await findFile());
      await call("synergy_cancel_checkout", { file_id: fileId });
      return `${during} -> ${describe(await findFile())}`;
    });
    await step("download the latest version", async () => {
      const saved = await call<{ saved_to: string; version: number }>("synergy_download_file", { file_id: fileId });
      const { readFile } = await import("node:fs/promises");
      return `v${saved.version} contains "${(await readFile(saved.saved_to, "utf8")).trim()}"`;
    });
    await step("delete", async () => {
      await call("synergy_delete_file", { file_id: fileId, description: "MCP live check: delete" });
      return `plain listing: ${describe(await findFile())}; with deleted: ${describe(await findFile(true))}`;
    });
    await step("restore", async () => {
      await call("synergy_restore_file", { file_id: fileId, description: "MCP live check: restore" });
      return describe(await findFile());
    });
    const copyName = `mcp-live-check-${stamp}-copy.txt`;
    const renamedName = `mcp-live-check-${stamp}-renamed.txt`;
    const copy = await step("copy within the folder under a new name", async () => {
      const result = await call<{ file_id?: string }>("synergy_copy_file", {
        file_id: fileId,
        folder_id: folderId,
        new_name: copyName,
        description: "MCP live check: copy",
      });
      console.log(`      copy id ${result.file_id}`);
      return result;
    });
    await step("copy to a name that exists is refused", async () => {
      try {
        await call("synergy_copy_file", { file_id: fileId, folder_id: folderId, new_name: copyName, description: "x" });
      } catch (error) {
        return `refused with "${error instanceof Error ? error.message : String(error)}"`;
      }
      throw new Error("the copy was accepted");
    });
    if (copy?.file_id) {
      const copyId = copy.file_id;
      const get = () => call<FileRow & { folder_id?: string }>("synergy_get_file", { file_id: copyId });
      await step("rename the copy", async () => {
        await call("synergy_rename_file", {
          file_id: copyId,
          new_name: renamedName,
          description: "MCP live check: rename",
        });
        const file = await get();
        return `now "${file.name}", ${describe(file)}`;
      });
      await step("rename to another extension is refused without change_extension", async () => {
        const result = await client.callTool({
          name: "synergy_rename_file",
          arguments: { file_id: copyId, new_name: `mcp-live-check-${stamp}.csv`, description: "x" },
        });
        if (!result.isError) throw new Error("the rename was accepted");
        return "refused";
      });
      await step("move the copy into a new sub-folder", async () => {
        const made = await call<{ folder_id: string }>("synergy_create_folder", {
          name: `mcp-live-check-${stamp}-moved`,
          parent_folder_id: folderId,
        });
        await call("synergy_move_file", {
          file_id: copyId,
          folder_id: made.folder_id,
          description: "MCP live check: move",
        });
        const file = await get();
        return `in sub-folder: ${file.folder_id === made.folder_id}, ${describe(file)}`;
      });
      await step("history of the copy", async () => {
        const history = await call<{ items: { version: number; change: string }[] }>("synergy_get_file_history", {
          file_id: copyId,
        });
        return history.items.map((item) => `v${item.version} ${item.change}`).join(", ");
      });
      await step("delete the copy", () =>
        call("synergy_delete_file", { file_id: copyId, description: "MCP live check: clean up" }),
      );
    }
    await step("delete again, to leave the folder clean", async () => {
      await call("synergy_delete_file", { file_id: fileId, description: "MCP live check: clean up" });
      return describe(await findFile());
    });
  }

  await step("create a sub-folder", async () => {
    const name = `mcp-live-check-${stamp}`;
    const created = await call<{ folder_id: string }>("synergy_create_folder", { name, parent_folder_id: folderId });
    const listed = (await call<FolderListing>("synergy_list_folder", { folder_id: folderId })).sub_folders;
    return `${created.folder_id}, listed in parent: ${listed.some((folder) => folder.id === created.folder_id)}`;
  });
}

interface TaskListing {
  total_items: number;
  items: { id: string; name: string; type?: string; state?: string }[];
}
if (tasksJobId) {
  const taskName = `mcp-live-check-${stamp}`;
  const findTask = async () =>
    (
      await call<TaskListing>("synergy_list_tasks", { job_id: tasksJobId, name: taskName, include_closed: true })
    ).items.find((item) => item.name === taskName);
  const task = await step("create a task", async () => {
    const created = await call<{ task_id: string }>("synergy_create_task", {
      job_id: tasksJobId,
      name: taskName,
      description: "MCP live check",
      task_type: taskType,
    });
    const listed = await findTask();
    console.log(
      `      task ${created.task_id}, listed: ${listed ? `type ${listed.type}, state ${listed.state}` : "no"}`,
    );
    return created;
  });
  if (task?.task_id) {
    await step("delete the task", async () => {
      await call("synergy_delete_task", { task_id: task.task_id, reason: "MCP live check: clean up" });
      return `still listed: ${(await findTask()) !== undefined}`;
    });
  }
} else {
  console.log("skip  tasks (no --tasks <job-id> <task-type> given)");
}

await client.close();
console.log(failures === 0 ? "live modify check passed" : `live modify check: ${failures} step(s) failed`);
process.exit(failures === 0 ? 0 : 1);
