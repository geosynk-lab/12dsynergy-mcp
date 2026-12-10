import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  addFile,
  cancelCheckout,
  checkInFile,
  checkoutFile,
  copyFile,
  deleteFile,
  getFile,
  moveFile,
  renameFile,
  restoreFile,
} from "../../client/files.js";
import { getFolderFiles } from "../../client/folders.js";
import type { SynergyHttp } from "../../client/http.js";
import { openLocalFile } from "../../util/localFile.js";
import { toolResult } from "../result.js";
import { shapeFile } from "../shapes.js";

const fileId = z.string().describe("File ID, e.g. 30000_1.");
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

export function registerModifyFileTools(server: McpServer, http: SynergyHttp, uploadDir: string | undefined) {
  server.registerTool(
    "synergy_upload_file",
    {
      title: "Upload file",
      description:
        "Uploads a file from this machine into a 12d Synergy folder. If a file of the same name is already there, the upload is refused unless new_version_if_exists is true, in which case it becomes that file's next version.",
      inputSchema: {
        folder_id: z.string().describe("Destination folder ID, e.g. 2000_1."),
        local_path: z.string().describe("Full path of the file on this machine."),
        file_name: z.string().optional().describe("Name to give the file in 12d Synergy. Defaults to the local name."),
        description: changeDescription,
        new_version_if_exists: z.boolean().default(false).describe("Add a new version when the name already exists."),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    ({ folder_id, local_path, file_name, description, new_version_if_exists }) =>
      toolResult(async () => {
        const local = await openLocalFile(local_path, uploadDir);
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
        const [file, local] = await Promise.all([getFile(http, file_id), openLocalFile(local_path, uploadDir)]);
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

  const extensionOf = (name: string) => (name.includes(".") ? (name.split(".").pop() ?? "").toLowerCase() : "");

  /** Refuses when the destination already holds the name; the server would otherwise decide by itself. */
  async function expectNameFree(folderId: string, name: string, skipFileId?: string) {
    const existing = await findByName(http, folderId, name);
    if (existing && existing.ID.IDString !== skipFileId) {
      throw new Error(
        `"${name}" already exists in the destination folder (file ${existing.ID.IDString}). Choose another name.`,
      );
    }
  }

  server.registerTool(
    "synergy_move_file",
    {
      title: "Move file",
      description:
        "Moves a file, with its versions and history, to another folder. Refused when the destination already has a file of that name.",
      inputSchema: {
        file_id: fileId,
        folder_id: z.string().describe("Destination folder ID, e.g. 2000_1."),
        description: changeDescription,
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    ({ file_id, folder_id, description }) =>
      toolResult(async () => {
        const file = await getFile(http, file_id);
        await expectNameFree(folder_id, file.FileName);
        const moved = await moveFile(http, { fileId: file_id, folderId: folder_id, name: file.FileName, description });
        expectAccepted(moved, "move the file");
        return {
          moved: true,
          file_id,
          file_name: file.FileName,
          from_folder_id: file.FolderID?.IDString,
          folder_id,
        };
      }),
  );

  server.registerTool(
    "synergy_copy_file",
    {
      title: "Copy file",
      description:
        "Copies the latest version of a file into a folder as a new file, optionally under a new name. Refused when the destination already has a file of that name.",
      inputSchema: {
        file_id: fileId,
        folder_id: z.string().describe("Destination folder ID; may be the file's own folder when new_name is given."),
        new_name: z.string().optional().describe("Name for the copy. Defaults to the file's name."),
        description: changeDescription,
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    ({ file_id, folder_id, new_name, description }) =>
      toolResult(async () => {
        const file = await getFile(http, file_id);
        const name = new_name?.trim() || file.FileName;
        await expectNameFree(folder_id, name);
        const copied = await copyFile(http, { fileId: file_id, folderId: folder_id, name, description });
        expectAccepted(copied, "copy the file");
        const copy = await findByName(http, folder_id, name);
        return { copied: true, source_file_id: file_id, file_id: copy?.ID.IDString, file_name: name, folder_id };
      }),
  );

  server.registerTool(
    "synergy_rename_file",
    {
      title: "Rename file",
      description:
        "Renames a file in its folder. The extension is kept unless change_extension is true, because another extension can make a file unusable.",
      inputSchema: {
        file_id: fileId,
        new_name: z.string().min(1).describe("New file name, with its extension."),
        change_extension: z.boolean().default(false).describe("Allow the new name to have another extension."),
        description: changeDescription,
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    ({ file_id, new_name, change_extension, description }) =>
      toolResult(async () => {
        const file = await getFile(http, file_id);
        if (!file.FolderID) throw new Error("The 12d Synergy server did not say which folder this file belongs to.");
        const name = new_name.trim();
        const extensionChanges = extensionOf(name) !== extensionOf(file.FileName);
        if (extensionChanges && !change_extension) {
          throw new Error(
            `"${name}" has another extension than "${file.FileName}". Keep the extension, or set change_extension to true.`,
          );
        }
        const folderId = file.FolderID.IDString;
        await expectNameFree(folderId, name, file_id);
        const renamed = await renameFile(http, { fileId: file_id, folderId, name, description }, extensionChanges);
        expectAccepted(renamed, "rename the file");
        return { renamed: true, file_id, previous_name: file.FileName, file_name: name };
      }),
  );
}
