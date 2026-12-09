import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getFolderFiles, getFolderItems } from "../../client/folders.js";
import type { SynergyHttp } from "../../client/http.js";
import { pagingInput, summarisePage } from "../../util/paging.js";
import { toolResult } from "../result.js";
import { shapeFile, shapeFolder } from "../shapes.js";

export function registerFolderTools(server: McpServer, http: SynergyHttp) {
  server.registerTool(
    "synergy_list_folder",
    {
      title: "List folder",
      description:
        "Lists a folder's sub-folders and its files. Files are paged; sub-folders are returned in full on every page.",
      inputSchema: {
        folder_id: z.string().describe("Folder ID, e.g. 327999_1."),
        filter: z.string().optional().describe("Only files whose name contains this text."),
        include_deleted: z.boolean().default(false).describe("Also list deleted files."),
        ...pagingInput,
      },
      annotations: { readOnlyHint: true },
    },
    ({ folder_id, filter, include_deleted, page, page_size }) =>
      toolResult(async () => {
        const [items, files] = await Promise.all([
          getFolderItems(http, folder_id),
          getFolderFiles(http, folder_id, { page, pageSize: page_size, filter, includeDeleted: include_deleted }),
        ]);
        return {
          folder_id,
          parent_folder_id: items.ParentFolderID?.IDString,
          job_id: items.JobID?.IDString,
          sub_folders: items.SubFolders.map(shapeFolder),
          files: summarisePage(files, shapeFile),
        };
      }),
  );
}
