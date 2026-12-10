import type { FlatTask } from "../client/tasks.js";
import { enumItemsOf, FILE_CHANGE_TYPES } from "../client/files.js";
import type {
  AttributeValueDto,
  ChangedFileDto,
  ContactDetailsDto,
  ContactDto,
  FileChangeDto,
  FileDto,
  FolderDto,
  IssueDto,
  IssuedFileDto,
  IssuedFileSetDto,
  JobDto,
  SearchAttributeDto,
} from "../client/types.js";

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

/** A job with the attributes set on it. */
export const shapeJobDetails = (job: JobDto) => ({
  ...shapeJob(job),
  created: job.CreatedDate ?? undefined,
  created_by: job.JobCreatorName ?? undefined,
  attributes: shapeAttributes(job.Attributes),
});

const changeName = (code: number) => FILE_CHANGE_TYPES[code] ?? `change type ${code}`;

export const shapeFileChange = (change: FileChangeDto) => ({
  version: change.version,
  change: changeName(change.change_type),
  by: change.change_by ?? undefined,
  when_utc: change.utc_change_time ?? undefined,
  description: change.file_change_data?.description || undefined,
});

export const shapeChangedFile = (file: ChangedFileDto) => ({
  id: file.Id.IDString,
  name: file.Name,
  change: changeName(file.ChangeType),
  changed: file.ChangeTime ?? undefined,
  folder_id: file.ParentFolderId?.IDString,
  job_id: file.ParentJobId?.IDString,
});

const fullName = (contact: ContactDto | null | undefined) =>
  contact ? `${contact.first_name ?? ""} ${contact.last_name ?? ""}`.trim() : undefined;

export const shapeContact = (contact: ContactDetailsDto) => ({
  id: contact.id.IDString,
  name: fullName(contact),
  email: contact.email || undefined,
  is_user: contact.is_user,
  active: contact.active,
});

/** A contact with its companies and attributes. */
export const shapeContactDetails = (contact: ContactDetailsDto) => ({
  ...shapeContact(contact),
  companies: (contact.companies ?? []).map((company) => ({ id: company.id.IDString, name: company.name ?? "" })),
  attributes: shapeAttributes(contact.attributes),
});

export const shapeIssuedFileSet = (set: IssuedFileSetDto) => ({
  id: set.id.IDString,
  name: set.name,
  description: set.description || undefined,
  latest_version: set.set_version,
  has_issues: set.has_issues,
  created: set.created_date_utc ?? undefined,
  created_by: fullName(set.created_by),
});

export const shapeIssuedFile = (file: IssuedFileDto) => ({
  id: file.file_id.IDString,
  name: file.file_name,
  version: file.version,
  path: file.path ?? undefined,
});

export const shapeIssue = (issue: IssueDto) => ({
  id: issue.id.IDString,
  issued: issue.issue_date ?? undefined,
  issued_by: fullName(issue.issued_by),
  recipients: issue.issued_to?.length ?? 0,
  note: issue.additional_note || undefined,
  transmittal_file: issue.transmittal_file_name || undefined,
});
