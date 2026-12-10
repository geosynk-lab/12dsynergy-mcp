import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { SynergyHttp } from "../../client/http.js";
import { createTask, deleteTask, getInitialTaskStates, getTaskTypes } from "../../client/tasks.js";
import { toolResult } from "../result.js";

export function registerModifyTaskTools(server: McpServer, http: SynergyHttp) {
  server.registerTool(
    "synergy_create_task",
    {
      title: "Create task",
      description:
        "Creates a task in a job, in the first initial state of its task type. If task_type is wrong or missing, the error lists the task types available.",
      inputSchema: {
        job_id: z.string().describe("Job ID, e.g. 100_1."),
        name: z.string().min(1).describe("Task name."),
        description: z.string().default("").describe("Task description."),
        task_type: z.string().optional().describe("Name of the task type."),
        parent_task_id: z.string().optional().describe("Create it as a sub-task of this task."),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    ({ job_id, name, description, task_type, parent_task_id }) =>
      toolResult(async () => {
        const types = await getTaskTypes(http);
        const wanted = task_type?.trim().toLowerCase();
        const type = wanted ? types.find((candidate) => candidate.name.trim().toLowerCase() === wanted) : undefined;
        if (!type) {
          const names = types.map((candidate) => candidate.name).join(", ");
          throw new Error(
            `${task_type ? `No task type is named "${task_type}".` : "Give a task_type."} Available: ${names}.`,
          );
        }
        const states = await getInitialTaskStates(http, type.task_type_id.IDString);
        const state = [...states].sort((a, b) => a.sort_order - b.sort_order)[0];
        if (!state) throw new Error(`The task type "${type.name}" has no initial state on this server.`);

        const created = await createTask(http, {
          jobId: job_id,
          name,
          description,
          taskType: type,
          state,
          parentTaskId: parent_task_id,
        });
        return { created: true, task_id: created.IDString, name, task_type: type.name, state: state.name, job_id };
      }),
  );

  server.registerTool(
    "synergy_delete_task",
    {
      title: "Delete task",
      description:
        "Deletes a task. This server has no tool to restore a task, so confirm with the user before calling this.",
      inputSchema: {
        task_id: z.string().describe("Task ID, e.g. 4410_1."),
        reason: z.string().min(1).describe("Why the task is being deleted; recorded by the server."),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    },
    ({ task_id, reason }) =>
      toolResult(async () => {
        if (!(await deleteTask(http, task_id, reason))) {
          throw new Error("The 12d Synergy server did not delete the task. Check its state and your permissions.");
        }
        return { deleted: true, task_id };
      }),
  );
}
