import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { SynergyHttp } from "../../client/http.js";
import { getJobTasks } from "../../client/tasks.js";
import { pageLocally, pagingInput } from "../../util/paging.js";
import { toolResult } from "../result.js";
import { shapeTask } from "../shapes.js";

export function registerTaskTools(server: McpServer, http: SynergyHttp) {
  server.registerTool(
    "synergy_list_tasks",
    {
      title: "List tasks",
      description:
        "Lists the tasks of a job, open tasks only unless include_closed is set. The first call for a job can take up to a minute on a job with many tasks; further calls within five minutes are fast.",
      inputSchema: {
        job_id: z.string().describe("Job ID, e.g. 100_1."),
        include_closed: z.boolean().default(false).describe("Also list closed tasks."),
        name: z.string().optional().describe("Only tasks whose name contains this text."),
        ...pagingInput,
      },
      annotations: { readOnlyHint: true },
    },
    ({ job_id, include_closed, name, page, page_size }) =>
      toolResult(async () => {
        const wanted = name?.trim().toLowerCase();
        const tasks = (await getJobTasks(http, job_id)).filter(
          (task) => (include_closed || !task.is_closed) && (!wanted || task.name.toLowerCase().includes(wanted)),
        );
        return pageLocally(tasks, page, page_size, shapeTask);
      }),
  );
}
