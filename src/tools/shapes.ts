import type { FileDto, FolderDto, JobDto } from "../client/types.js";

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
  state: file.State,
  latest_version: file.LatestVersion,
  size: file.SizeReadable ?? `${file.Size} bytes`,
  type: file.FileType ?? undefined,
  checked_out: file.IsCheckedOut,
  last_changed_by: file.LastChangedBy ?? undefined,
  last_changed: file.LastChangedTime ?? undefined,
});
