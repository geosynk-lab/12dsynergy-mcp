import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { createFolder, getFolderItems } from "../../client/folders.js";
import type { SynergyHttp } from "../../client/http.js";
import { toolResult } from "../result.js";

export function registerModifyFolderTools(server: McpServer, http: SynergyHttp) {
  server.registerTool(
    "synergy_create_folder",
    {
      title: "Create folder",
      description:
        "Creates a folder inside another folder, or at the top level of a job. Give parent_folder_id, or job_id for a top-level folder. The new folder inherits its parent's permissions, attributes and naming rules.",
      inputSchema: {
        name: z.string().min(1).describe("Name of the new folder."),
        parent_folder_id: z.string().optional().describe("Folder to create it in, e.g. 327999_1."),
        job_id: z.string().optional().describe("Job to create a top-level folder in, e.g. 93_1."),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    ({ name, parent_folder_id, job_id }) =>
      toolResult(async () => {
        if (!parent_folder_id && !job_id) throw new Error("Give parent_folder_id, or job_id for a top-level folder.");
        // A folder is always created within a job; when only the parent is given, ask the server which job it is in.
        const jobId = job_id ?? (await getFolderItems(http, parent_folder_id as string)).JobID?.IDString;
        if (!jobId) throw new Error("The 12d Synergy server did not say which job the parent folder belongs to.");
        const created = await createFolder(http, { jobId, parentFolderId: parent_folder_id, name });
        return { created: true, folder_id: created.IDString, name, parent_folder_id, job_id: jobId };
      }),
  );
}
