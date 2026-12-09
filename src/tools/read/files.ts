import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { downloadFile, getChangedFiles, getFile, getFileHistory } from "../../client/files.js";
import type { SynergyHttp } from "../../client/http.js";
import { saveDownload } from "../../util/download.js";
import { pagingInput, summarisePage } from "../../util/paging.js";
import { toolResult } from "../result.js";
import { shapeChangedFile, shapeFileChange, shapeFileDetails } from "../shapes.js";

export function registerFileTools(server: McpServer, http: SynergyHttp, downloadDir: string) {
  server.registerTool(
    "synergy_get_file",
    {
      title: "Get file",
      description:
        "Returns a file's details: name, path, state, latest version, size, who last changed it, and the attributes set on it.",
      inputSchema: { file_id: z.string().describe("File ID, e.g. 5527001_1.") },
      annotations: { readOnlyHint: true },
    },
    ({ file_id }) => toolResult(async () => shapeFileDetails(await getFile(http, file_id))),
  );

  server.registerTool(
    "synergy_download_file",
    {
      title: "Download file",
      description:
        "Downloads one version of a file to the local download folder and returns the saved path. Does not return the file's content.",
      inputSchema: {
        file_id: z.string().describe("File ID, e.g. 5527001_1."),
        version: z.number().int().min(1).optional().describe("Version to download. Defaults to the latest."),
      },
      // Reads from the server, but writes a file on this machine.
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    ({ file_id, version }) =>
      toolResult(async () => {
        const file = await getFile(http, file_id);
        const chosenVersion = version ?? file.LatestVersion;
        const response = await downloadFile(http, file_id, chosenVersion);
        // One sub-folder per file and version, so same-named files from different folders never overwrite each other.
        const subFolder = `${file.ID.IDString}_v${chosenVersion}`;
        const target = await saveDownload(response, downloadDir, subFolder, file.FileName);

        return {
          saved_to: target,
          file_name: file.FileName,
          version: chosenVersion,
          size: file.SizeReadable ?? undefined,
        };
      }),
  );

  server.registerTool(
    "synergy_get_file_history",
    {
      title: "Get file history",
      description:
        "Lists the changes made to a file, newest first: version, kind of change, who, when (UTC) and the change description.",
      inputSchema: { file_id: z.string().describe("File ID, e.g. 5527001_1."), ...pagingInput },
      annotations: { readOnlyHint: true },
    },
    ({ file_id, page, page_size }) =>
      toolResult(async () => {
        const history = await getFileHistory(http, file_id, page, page_size);
        return summarisePage({ ...history, Result: history.History }, shapeFileChange);
      }),
  );

  server.registerTool(
    "synergy_list_changed_files",
    {
      title: "List changed files",
      description:
        "Lists the files added, changed, deleted, moved or renamed since a date, in a job or in a folder. Give job_id or folder_id. A file changed more than once is listed once, with its latest change.",
      inputSchema: {
        job_id: z.string().optional().describe("Job ID, e.g. 93_1."),
        folder_id: z.string().optional().describe("Folder ID, e.g. 327999_1."),
        since: z
          .string()
          .describe("Date or date and time to list changes from, e.g. 2026-03-01 or 2026-03-01T09:00:00Z."),
        recursive: z.boolean().default(true).describe("Include sub-jobs and sub-folders."),
        ...pagingInput,
      },
      annotations: { readOnlyHint: true },
    },
    ({ job_id, folder_id, since, recursive, page, page_size }) =>
      toolResult(async () => {
        if (!job_id === !folder_id) throw new Error("Give job_id or folder_id, one of the two.");
        const from = new Date(since);
        if (Number.isNaN(from.getTime())) throw new Error(`"${since}" is not a date. Use a form such as 2026-03-01.`);
        const changed = await getChangedFiles(http, {
          jobId: job_id,
          folderId: folder_id,
          since: from,
          recursive,
          page,
          pageSize: page_size,
        });
        return { since_utc: from.toISOString(), ...summarisePage(changed, shapeChangedFile) };
      }),
  );
}
