import type { SynergyHttp } from "./http.js";
import { toEntityId } from "./ids.js";
import type { TaskDto } from "./types.js";

// The server returns a job's whole task tree in one response, which can be many megabytes.
const TASKS_TIMEOUT_MS = 180_000;
const CACHE_MS = 5 * 60_000;

export interface FlatTask extends TaskDto {
  parentId: string | undefined;
}

const cache = new WeakMap<SynergyHttp, Map<string, { at: number; tasks: FlatTask[] }>>();

/**
 * Returns every task of a job as a flat list. The API has no paging for tasks, so the list is
 * kept for a few minutes to make paging and filtering through it cheap.
 */
export async function getJobTasks(http: SynergyHttp, jobId: string, now: number = Date.now()): Promise<FlatTask[]> {
  const key = toEntityId(jobId).IDString;
  const perServer = cache.get(http) ?? new Map<string, { at: number; tasks: FlatTask[] }>();
  cache.set(http, perServer);
  const cached = perServer.get(key);
  if (cached && now - cached.at < CACHE_MS) return cached.tasks;

  const response = await http.raw("GET", "/api/v1/tasks/getTaskList", { job_id: key }, undefined, TASKS_TIMEOUT_MS);
  const tree = ((await response.json()) as TaskDto[] | null) ?? [];
  const tasks: FlatTask[] = [];
  const walk = (task: TaskDto, parentId: string | undefined) => {
    tasks.push({ ...task, children: null, parentId });
    for (const child of task.children ?? []) walk(child, task.id.IDString);
  };
  for (const task of tree) walk(task, undefined);
  perServer.set(key, { at: now, tasks });
  return tasks;
}
