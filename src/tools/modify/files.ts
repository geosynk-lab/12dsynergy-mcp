import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  addFile,
  cancelCheckout,
  checkInFile,
  checkoutFile,
  deleteFile,
  getFile,
  restoreFile,
} from "../../client/files.js";
import { getFolderFiles } from "../../client/folders.js";
import type { SynergyHttp } from "../../client/http.js";
import { openLocalFile } from "../../util/localFile.js";
import { toolResult } from "../result.js";
import { shapeFile } from "../shapes.js";

const fileId = z.string().describe("File ID, e.g. 5527001_1.");
const changeDescription = z.string().min(1).describe("Change description recorded in the file's history.");

/** The file of this name in a folder, deleted ones included. 12d Synergy names are not case-sensitive. */
async function findByName(http: SynergyHttp, folderId: string, fileName: string) {
  const listed = await getFolderFiles(http, folderId, {
    page: 1,
    pageSize: 100,
    filter: fileName,
    includeDeleted: true,
  });
  return listed.Result.find((file) => file.FileName.toLowerCase() === fileName.toLowerCase());
}

/** The server answers these calls with true or false; false means it refused without saying why. */
function expectAccepted(accepted: boolean, action: string): void {
  if (!accepted)
    throw new Error(`The 12d Synergy server did not ${action}. Check the file's state and your permissions.`);
}

export function registerModifyFileTools(server: McpServer, http: SynergyHttp) {
  server.registerTool(
    "synergy_upload_file",
    {
      title: "Upload file",
      description:
        "Uploads a file from this machine into a 12d Synergy folder. If a file of the same name is already there, the upload is refused unless new_version_if_exists is true, in which case it becomes that file's next version.",
      inputSchema: {
        folder_id: z.string().describe("Destination folder ID, e.g. 327999_1."),
        local_path: z.string().describe("Full path of the file on this machine."),
        file_name: z.string().optional().describe("Name to give the file in 12d Synergy. Defaults to the local name."),
        description: changeDescription,
        new_version_if_exists: z.boolean().default(false).describe("Add a new version when the name already exists."),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    ({ folder_id, local_path, file_name, description, new_version_if_exists }) =>
      toolResult(async () => {
        const local = await openLocalFile(local_path);
        const fileName = file_name?.trim() || local.name;
        // The server itself never refuses a name that exists: it silently adds a version. So the check is made here.
        const existing = await findByName(http, folder_id, fileName);
        if (existing && !new_version_if_exists) {
          throw new Error(
            `"${fileName}" already exists in this folder (file ${existing.ID.IDString}, version ${existing.LatestVersion}). Set new_version_if_exists to add a new version, or give another file_name.`,
          );
        }
        const accepted = await addFile(
          http,
          folder_id,
          { content: local.content, fileName, description, lastModified: local.lastModified },
          new_version_if_exists,
        );
        expectAccepted(accepted, "accept the upload");
        const uploaded = await findByName(http, folder_id, fileName);
        return {
          uploaded: true,
          folder_id,
          file_id: uploaded?.ID.IDString,
          file_name: fileName,
          version: uploaded?.LatestVersion,
          bytes: local.size,
        };
      }),
  );

  server.registerTool(
    "synergy_checkout_file",
    {
      title: "Check out file",
      description: "Checks out a file to you, so others cannot change it until you check it in or cancel.",
      inputSchema: { file_id: fileId },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    ({ file_id }) =>
      toolResult(async () => {
        const result = await checkoutFile(http, file_id);
        if (!result.Success) expectAccepted(false, "check out the file");
        return { checked_out: true, file: result.File ? shapeFile(result.File) : undefined };
      }),
  );

  server.registerTool(
    "synergy_checkin_file",
    {
      title: "Check in file",
      description:
        "Checks in new content for a file you have checked out, creating its next version. The file keeps its name in 12d Synergy.",
      inputSchema: {
        file_id: fileId,
        local_path: z.string().describe("Full path of the new content on this machine."),
        description: changeDescription,
        keep_checked_out: z.boolean().default(false).describe("Keep the file checked out to you afterwards."),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    ({ file_id, local_path, description, keep_checked_out }) =>
      toolResult(async () => {
        const [file, local] = await Promise.all([getFile(http, file_id), openLocalFile(local_path)]);
        const accepted = await checkInFile(
          http,
          file_id,
          { content: local.content, fileName: file.FileName, description, lastModified: local.lastModified },
          keep_checked_out,
        );
        expectAccepted(accepted, "accept the check-in");
        return {
          checked_in: true,
          file_id,
          file_name: file.FileName,
          previous_version: file.LatestVersion,
          bytes: local.size,
        };
      }),
  );

  server.registerTool(
    "synergy_cancel_checkout",
    {
      title: "Cancel check-out",
      description: "Cancels your check-out of a file without changing it.",
      inputSchema: { file_id: fileId },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    ({ file_id }) =>
      toolResult(async () => {
        expectAccepted(await cancelCheckout(http, file_id), "cancel the check-out");
        return { check_out_cancelled: true, file_id };
      }),
  );

  server.registerTool(
    "synergy_delete_file",
    {
      title: "Delete file",
      description:
        "Marks a file as deleted. The file and its versions stay on the server and synergy_restore_file brings it back. This tool cannot remove a file permanently.",
      inputSchema: { file_id: fileId, description: changeDescription },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    },
    ({ file_id, description }) =>
      toolResult(async () => {
        const file = await getFile(http, file_id);
        expectAccepted(await deleteFile(http, file_id, description), "delete the file");
        return {
          deleted: true,
          file_id,
          file_name: file.FileName,
          path: file.Path ?? undefined,
          undo: "synergy_restore_file",
        };
      }),
  );

  server.registerTool(
    "synergy_restore_file",
    {
      title: "Restore file",
      description: "Restores a file that was marked as deleted, into the folder it was in.",
      inputSchema: { file_id: fileId, description: changeDescription },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    ({ file_id, description }) =>
      toolResult(async () => {
        const file = await getFile(http, file_id);
        if (!file.FolderID) throw new Error("The 12d Synergy server did not say which folder this file belongs to.");
        expectAccepted(await restoreFile(http, file_id, file.FolderID.IDString, description), "restore the file");
        return { restored: true, file_id, file_name: file.FileName, folder_id: file.FolderID.IDString };
      }),
  );
}
