import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { SynergyHttp } from "../../client/http.js";
import { getJob, getJobItems, searchJobs } from "../../client/jobs.js";
import { pagingInput, summarisePage } from "../../util/paging.js";
import { toolResult } from "../result.js";
import { shapeFolder, shapeJob, shapeJobDetails } from "../shapes.js";

export function registerJobTools(server: McpServer, http: SynergyHttp) {
  server.registerTool(
    "synergy_search_jobs",
    {
      title: "Search jobs",
      description:
        "Finds 12d Synergy jobs (projects). Leave both terms empty to list all jobs. Returns job IDs for use with synergy_list_job_items.",
      inputSchema: {
        name: z.string().optional().describe("Text that appears anywhere in the job name."),
        starts_with: z.string().optional().describe("Text the job name starts with."),
        ...pagingInput,
      },
      annotations: { readOnlyHint: true },
    },
    ({ name, starts_with, page, page_size }) =>
      toolResult(async () =>
        summarisePage(
          await searchJobs(http, { name, quickSearchTerm: starts_with, page, pageSize: page_size }),
          shapeJob,
        ),
      ),
  );

  server.registerTool(
    "synergy_get_job",
    {
      title: "Get job",
      description: "Returns a job's details: name, description, path, who created it and when, and its attributes.",
      inputSchema: { job_id: z.string().describe("Job ID, e.g. 100_1.") },
      annotations: { readOnlyHint: true },
    },
    ({ job_id }) => toolResult(async () => shapeJobDetails(await getJob(http, job_id))),
  );

  server.registerTool(
    "synergy_list_job_items",
    {
      title: "List job items",
      description:
        "Lists the sub-jobs and top-level folders of a job. Use synergy_list_folder with a folder ID to see files.",
      inputSchema: { job_id: z.string().describe("Job ID, e.g. 100_1.") },
      annotations: { readOnlyHint: true },
    },
    ({ job_id }) =>
      toolResult(async () => {
        const items = await getJobItems(http, job_id);
        return { job_id, sub_jobs: items.SubJobs.map(shapeJob), folders: items.SubFolders.map(shapeFolder) };
      }),
  );
}
