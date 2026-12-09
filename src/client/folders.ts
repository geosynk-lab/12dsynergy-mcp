import type { SynergyHttp } from "./http.js";
import { toWritableEntityId } from "./server.js";
import type { EntityId, FileDto, FolderItemsDto, Paged } from "./types.js";

export function getFolderItems(http: SynergyHttp, folderId: string): Promise<FolderItemsDto> {
  return http.get<FolderItemsDto>(`/api/v1/folders/${encodeURIComponent(folderId)}/items`);
}

export interface FolderFilesQuery {
  page: number;
  pageSize: number;
  filter?: string | undefined;
  includeDeleted: boolean;
}

export function getFolderFiles(http: SynergyHttp, folderId: string, query: FolderFilesQuery): Promise<Paged<FileDto>> {
  return http.get<Paged<FileDto>>(`/api/v1/folders/${encodeURIComponent(folderId)}/files`, {
    retrieve_attributes: false,
    page: query.page,
    page_size: query.pageSize,
    filter: query.filter ?? "",
    show_deleted_files: query.includeDeleted,
  });
}

export interface NewFolder {
  jobId: string;
  /** Omit to create the folder at the top level of the job. */
  parentFolderId?: string | undefined;
  name: string;
}

/** Creates a folder that inherits its parent's permissions, attributes and naming rules. */
export async function createFolder(http: SynergyHttp, folder: NewFolder): Promise<EntityId> {
  return http.post<EntityId>("/api/v1/folders/create", {
    job_id: await toWritableEntityId(http, folder.jobId),
    parent_folder_id: folder.parentFolderId ? await toWritableEntityId(http, folder.parentFolderId) : null,
    folder_name: folder.name,
    inherit_permission: true,
    inherit_file_change_attributes: true,
    inherit_naming_rules: true,
    managed_folder: false,
    allowed_file_types: [],
  });
}
