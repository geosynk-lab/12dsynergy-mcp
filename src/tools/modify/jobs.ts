import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { SynergyHttp } from "../../client/http.js";
import { createJob } from "../../client/jobs.js";
import { toolResult } from "../result.js";

export function registerModifyJobTools(server: McpServer, http: SynergyHttp) {
  server.registerTool(
    "synergy_create_job",
    {
      title: "Create job",
      description:
        "Creates a job inside another job, or at the top level when parent_job_id is left out. The new job inherits its parent's permissions and file naming rules. This server has no tool to delete a job, so confirm the name and the parent with the user before calling this.",
      inputSchema: {
        name: z.string().min(1).describe("Name of the new job."),
        description: z.string().default("").describe("Job description."),
        parent_job_id: z.string().optional().describe("Job to create it in, e.g. 93_1."),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    ({ name, description, parent_job_id }) =>
      toolResult(async () => {
        const created = await createJob(http, { name, description, parentJobId: parent_job_id });
        return { created: true, job_id: created.IDString, name, parent_job_id };
      }),
  );
}
