import type { SynergyHttp } from "./http.js";
import type { FileDto, FolderItemsDto, Paged } from "./types.js";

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
