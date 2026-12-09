/** Shapes returned by the 12d Synergy REST API. Only the fields this server uses are listed. */

export interface EntityId {
  IDString: string;
}

export interface Paged<T> {
  PageNumber: number;
  PageSize: number;
  TotalRows: number;
  TotalPages: number;
  Result: T[];
}

export interface JobDto {
  ID: EntityId;
  Name: string;
  Description: string | null;
  Path: string | null;
  Type: string | null;
  CreatedDate: string | null;
  JobCreatorName: string | null;
  ParentJobID: EntityId | null;
  NoOfChildren: number;
  NoOfFolders: number;
}

export interface FolderDto {
  ID: EntityId;
  Name: string;
  ParentFolderID: EntityId | null;
  JobID: EntityId | null;
  NoOfSubFolders: number;
  UpdatedOn: string | null;
}

export interface FileDto {
  ID: EntityId;
  FileName: string;
  FolderID: EntityId | null;
  Path: string | null;
  State: string;
  LatestVersion: number;
  Size: number;
  SizeReadable: string | null;
  FileType: string | null;
  IsCheckedOut: boolean;
  LastChangedBy: string | null;
  LastChangedTime: string | null;
}

export interface JobItemsDto {
  SubJobs: JobDto[];
  SubFolders: FolderDto[];
}

export interface FolderItemsDto {
  FolderID: EntityId;
  ParentFolderID: EntityId | null;
  JobID: EntityId | null;
  SubFolders: FolderDto[];
}
