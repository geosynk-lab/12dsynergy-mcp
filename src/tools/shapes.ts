import type { FlatTask } from "../client/tasks.js";
import { enumItemsOf } from "../client/files.js";
import type { AttributeValueDto, FileDto, FolderDto, JobDto, SearchAttributeDto } from "../client/types.js";

/** Compact views of API records: what a model needs to pick the next call, and nothing else. */

export const shapeJob = (job: JobDto) => ({
  id: job.ID.IDString,
  name: job.Name,
  description: job.Description || undefined,
  path: job.Path ?? undefined,
  type: job.Type ?? undefined,
  parent_job_id: job.ParentJobID?.IDString,
  sub_jobs: job.NoOfChildren,
  folders: job.NoOfFolders,
});

export const shapeFolder = (folder: FolderDto) => ({
  id: folder.ID.IDString,
  name: folder.Name,
  sub_folders: folder.NoOfSubFolders,
  updated: folder.UpdatedOn ?? undefined,
});

export const shapeFile = (file: FileDto) => ({
  id: file.ID.IDString,
  name: file.FileName,
  path: file.Path ?? undefined,
  folder_id: file.FolderID?.IDString,
  state: file.State ?? undefined,
  latest_version: file.LatestVersion,
  size: file.SizeReadable ?? `${file.Size} bytes`,
  type: file.FileType ?? undefined,
  checked_out: file.IsCheckedOut,
  last_changed_by: file.LastChangedBy ?? undefined,
  last_changed: file.LastChangedTime ?? undefined,
});

const plainValue = (value: AttributeValueDto["value"]) =>
  value !== null && typeof value === "object" ? (value._value ?? null) : value;

const shapeAttributes = (attributes: AttributeValueDto[] | null | undefined) =>
  (attributes ?? []).map((attribute) => ({
    name: attribute.display_name ?? attribute.name ?? "",
    value: plainValue(attribute.value),
  }));

/** A file with the attributes set on it. */
export const shapeFileDetails = (file: FileDto) => ({
  ...shapeFile(file),
  attributes: shapeAttributes(file.Attributes),
  change_attributes: shapeAttributes(file.ChangeAttributes),
});

export const shapeSearchAttribute = (attribute: SearchAttributeDto) => {
  const choices = enumItemsOf(attribute).map((item) => item.display_name ?? item.value ?? "");
  return {
    name: attribute.Name,
    kind: attribute.Context,
    type: choices.length > 0 ? "choice" : (attribute.Attribute.AttributeTypeName?.split(".").pop() ?? "unknown"),
    values: choices.length > 0 ? choices : undefined,
  };
};

export const shapeTask = (task: FlatTask) => ({
  id: task.id.IDString,
  name: task.name,
  parent_task_id: task.parentId,
  path: task.task_path ?? undefined,
  type: task.task_type?.name ?? undefined,
  state: task.task_state_name ?? undefined,
  closed: task.is_closed,
  progress: task.progress,
  start: task.start_date_utc ?? undefined,
  due: task.due_date_utc ?? undefined,
  assigned_to: (task.AssignedContacts ?? []).map((c) => `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim()),
  description: task.description ? task.description.slice(0, 300) : undefined,
});
