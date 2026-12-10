import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { SynergyHttp } from "../../client/http.js";
import {
  downloadIssuedFiles,
  downloadTransmittal,
  getIssueDetails,
  getIssuedFileSet,
  getIssuedFileSets,
  getIssuedFileSetVersionFiles,
  getJobFileSetTypes,
} from "../../client/issuedFiles.js";
import type { IssueContactDto } from "../../client/types.js";
import { saveDownload } from "../../util/download.js";
import { pageLocally, pagingInput } from "../../util/paging.js";
import { toolResult } from "../result.js";
import { shapeContact, shapeIssue, shapeIssuedFile, shapeIssuedFileSet } from "../shapes.js";

const recipients = (list: IssueContactDto[] | null) =>
  (list ?? []).flatMap((entry) => (entry.contact ? [shapeContact(entry.contact)] : []));

export function registerIssuedFileTools(server: McpServer, http: SynergyHttp, downloadDir: string) {
  server.registerTool(
    "synergy_list_issued_file_sets",
    {
      title: "List issued file sets",
      description:
        "Lists a job's issued file sets, grouped by set type. An issued file set is a list of files that is released (issued) to contacts, usually with a transmittal.",
      inputSchema: { job_id: z.string().describe("Job ID, e.g. 100_1.") },
      annotations: { readOnlyHint: true },
    },
    ({ job_id }) =>
      toolResult(async () => {
        const types = await getJobFileSetTypes(http, job_id);
        const listed = await Promise.all(
          types.map(async (type) => ({
            type_id: type.type_id.IDString,
            type: type.type_name ?? "",
            sets:
              type.num_file_sets > 0
                ? (await getIssuedFileSets(http, job_id, type.type_id.IDString)).map(shapeIssuedFileSet)
                : [],
          })),
        );
        return { job_id, total_sets: listed.reduce((sum, type) => sum + type.sets.length, 0), types: listed };
      }),
  );

  server.registerTool(
    "synergy_get_issued_file_set",
    {
      title: "Get issued file set",
      description:
        "Describes an issued file set. With set_id alone: each version of the set, how many files it holds and the issues made from it. With version as well: the files in that version, paged. With issue_id instead: that issue's files, recipients, note and transmittal.",
      inputSchema: {
        set_id: z.string().optional().describe("Issued file set ID."),
        version: z.number().int().min(1).optional().describe("With set_id: list the files of this set version."),
        issue_id: z.string().optional().describe("Issue ID, from the issues of a set."),
        ...pagingInput,
      },
      annotations: { readOnlyHint: true },
    },
    ({ set_id, version, issue_id, page, page_size }) =>
      toolResult(async () => {
        if (issue_id) {
          const issue = await getIssueDetails(http, issue_id);
          return {
            issue_id: issue.IssueID.IDString,
            set_id: issue.IssueSetID.IDString,
            note: issue.Notes || undefined,
            to: recipients(issue.To),
            cc: recipients(issue.Cc),
            transmittal_file: issue.HasTransmittalFile ? (issue.TransmittalFileName ?? undefined) : undefined,
            files: (issue.Files ?? []).map((file) => ({
              id: file.file_id.IDString,
              name: file.file_name,
              version: file.version,
            })),
          };
        }
        if (!set_id) throw new Error("Give set_id, or issue_id for one issue.");
        if (version !== undefined) {
          const files = await getIssuedFileSetVersionFiles(http, set_id, version);
          return { set_id, version, files: pageLocally(files, page, page_size, shapeIssuedFile) };
        }
        const set = await getIssuedFileSet(http, set_id);
        return {
          ...shapeIssuedFileSet(set),
          versions: (set.versions ?? []).map((entry) => ({
            version: entry.version,
            files: entry.files?.length ?? 0,
            issues: (entry.issues ?? []).map(shapeIssue),
          })),
        };
      }),
  );

  server.registerTool(
    "synergy_download_issue",
    {
      title: "Download issue",
      description:
        "Saves what was issued to the local download folder and returns the saved path: either a zip of the issue's files, or the issue's transmittal document. Does not return the content.",
      inputSchema: {
        issue_id: z.string().describe("Issue ID, from synergy_get_issued_file_set."),
        what: z
          .enum(["files", "transmittal"])
          .default("files")
          .describe("The issued files as a zip, or the transmittal."),
        include_transmittal: z.boolean().default(true).describe("With files: put the transmittal in the zip too."),
      },
      // Reads from the server, but writes a file on this machine.
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    ({ issue_id, what, include_transmittal }) =>
      toolResult(async () => {
        const issue = await getIssueDetails(http, issue_id);
        const setId = issue.IssueSetID.IDString;
        const subFolder = `issue_${issue.IssueID.IDString}`;
        if (what === "transmittal") {
          const fileName = issue.HasTransmittalFile ? issue.TransmittalFileName : null;
          if (!fileName) throw new Error("This issue has no transmittal document stored on the server.");
          const response = await downloadTransmittal(http, issue_id, setId, fileName);
          return { saved_to: await saveDownload(response, downloadDir, subFolder, fileName), what };
        }
        const response = await downloadIssuedFiles(http, issue_id, setId, include_transmittal);
        const saved = await saveDownload(response, downloadDir, subFolder, `${subFolder}.zip`);
        return { saved_to: saved, what, files: issue.Files?.length ?? 0 };
      }),
  );
}
