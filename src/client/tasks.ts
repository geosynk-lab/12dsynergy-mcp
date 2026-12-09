import type { SynergyHttp } from "./http.js";
import { toEntityId } from "./ids.js";
import { toWritableEntityId } from "./server.js";
import type { EntityId, TaskDto } from "./types.js";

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

/** Forgets cached task lists, so the next listing shows a change just made. */
function forgetTasks(http: SynergyHttp): void {
  cache.delete(http);
}

export interface TaskTypeDto {
  task_type_id: EntityId;
  name: string;
}

export interface TaskStateDto {
  id: EntityId;
  name: string;
  sort_order: number;
}

export function getTaskTypes(http: SynergyHttp): Promise<TaskTypeDto[]> {
  return http.get<TaskTypeDto[]>("/api/v1/tasks/getTaskTypes", { get_attributes: false });
}

export function getInitialTaskStates(http: SynergyHttp, taskTypeId: string): Promise<TaskStateDto[]> {
  return http.get<TaskStateDto[]>("/api/v1/tasks/getInitialTaskStates", { task_type_id: taskTypeId });
}

export interface NewTask {
  jobId: string;
  name: string;
  description: string;
  taskType: TaskTypeDto;
  state: TaskStateDto;
  parentTaskId?: string | undefined;
}

export async function createTask(http: SynergyHttp, task: NewTask): Promise<EntityId> {
  const created = await http.post<EntityId>("/api/v1/tasks", {
    name: task.name,
    description: task.description,
    project_id: await toWritableEntityId(http, task.jobId),
    task_type_id: task.taskType.task_type_id,
    task_state: { id: task.state.id, name: task.state.name },
    parent_item_id: task.parentTaskId ? await toWritableEntityId(http, task.parentTaskId) : null,
  });
  forgetTasks(http);
  return created;
}

export async function deleteTask(http: SynergyHttp, taskId: string, description: string): Promise<boolean> {
  const deleted = await http.delete<boolean>("/api/v1/tasks", { task_id: toEntityId(taskId).IDString, description });
  forgetTasks(http);
  return deleted;
}
