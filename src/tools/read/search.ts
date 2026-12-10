import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  findCustomSearchAttributes,
  getStandardFileSearchAttributes,
  SEARCH_OPERATORS,
  searchFiles,
  type SearchOperator,
} from "../../client/files.js";
import type { SynergyHttp } from "../../client/http.js";
import { pagingInput, summarisePage } from "../../util/paging.js";
import { toolResult } from "../result.js";
import { shapeFile, shapeSearchAttribute } from "../shapes.js";

const operators = Object.keys(SEARCH_OPERATORS) as [SearchOperator, ...SearchOperator[]];

export function registerSearchTools(server: McpServer, http: SynergyHttp) {
  server.registerTool(
    "synergy_list_file_search_attributes",
    {
      title: "List file search attributes",
      description:
        "Lists attribute names that synergy_search_files accepts as filters: the standard ones, plus custom file attributes whose name starts with `name`. Choice attributes list their allowed values.",
      inputSchema: {
        name: z
          .string()
          .optional()
          .describe(
            "Also list custom attributes whose name starts with this. An empty string lists every custom attribute.",
          ),
      },
      annotations: { readOnlyHint: true },
    },
    ({ name }) =>
      toolResult(async () => {
        const [standard, custom] = await Promise.all([
          getStandardFileSearchAttributes(http),
          name !== undefined ? findCustomSearchAttributes(http, name) : Promise.resolve([]),
        ]);
        return { standard: standard.map(shapeSearchAttribute), custom: custom.map(shapeSearchAttribute) };
      }),
  );

  server.registerTool(
    "synergy_search_files",
    {
      title: "Search files",
      description:
        "Searches files inside one job or one folder by file name, content text and attribute filters. Give exactly one of job_id or folder_id. Searching a large job can take up to a minute; a file name or a folder scope makes it faster.",
      inputSchema: {
        job_id: z.string().optional().describe("Search within this job, e.g. 93_1."),
        folder_id: z.string().optional().describe("Search within this folder, e.g. 327999_1."),
        include_sub_levels: z.boolean().default(true).describe("Also search sub-jobs or sub-folders."),
        file_name: z
          .string()
          .optional()
          .describe("Text that appears in the file name, e.g. survey or .pdf. * stands for any text."),
        contents: z.string().optional().describe("Text that appears inside the file, where the server has indexed it."),
        filters: z
          .array(
            z.object({
              attribute: z.string().describe("Attribute name from synergy_list_file_search_attributes."),
              operator: z.enum(operators).default("="),
              value: z
                .union([z.string(), z.number(), z.boolean()])
                .describe("For a choice attribute, one of its listed values."),
            }),
          )
          .default([])
          .describe("Attribute filters; a file must match all of them."),
        include_deleted: z.boolean().default(false).describe("Also return deleted files."),
        ...pagingInput,
      },
      annotations: { readOnlyHint: true },
    },
    (input) =>
      toolResult(async () => {
        if ((input.job_id === undefined) === (input.folder_id === undefined)) {
          throw new Error("Give exactly one of job_id or folder_id.");
        }
        const found = await searchFiles(http, {
          scope: input.job_id !== undefined ? "job" : "folder",
          scopeId: (input.job_id ?? input.folder_id) as string,
          recursive: input.include_sub_levels,
          fileName: input.file_name,
          contents: input.contents,
          filters: input.filters,
          includeDeleted: input.include_deleted,
          page: input.page,
          pageSize: input.page_size,
        });
        return summarisePage(found, shapeFile);
      }),
  );
}
