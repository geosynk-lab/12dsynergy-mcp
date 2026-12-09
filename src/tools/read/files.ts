import { createWriteStream } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { downloadFile, getFile } from "../../client/files.js";
import type { SynergyHttp } from "../../client/http.js";
import { resolveDownloadPath } from "../../util/paths.js";
import { toolResult } from "../result.js";
import { shapeFileDetails } from "../shapes.js";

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
        // One sub-folder per file and version, so same-named files from different folders never overwrite each other.
        const folderName = `${file.ID.IDString}_v${chosenVersion}`.replace(/[^A-Za-z0-9_-]/g, "_");
        const target = resolveDownloadPath(path.join(downloadDir, folderName), file.FileName);

        const response = await downloadFile(http, file_id, chosenVersion);
        if (!response.body) throw new Error("The 12d Synergy server returned an empty download.");
        await mkdir(path.dirname(target), { recursive: true });
        await pipeline(Readable.fromWeb(response.body), createWriteStream(target));

        return {
          saved_to: target,
          file_name: file.FileName,
          version: chosenVersion,
          size: file.SizeReadable ?? undefined,
        };
      }),
  );
}
