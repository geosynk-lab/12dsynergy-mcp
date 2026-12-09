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
  Attributes?: AttributeValueDto[] | null;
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
  State: string | null;
  LatestVersion: number;
  Size: number;
  SizeReadable: string | null;
  FileType: string | null;
  IsCheckedOut: boolean;
  LastChangedBy: string | null;
  LastChangedTime: string | null;
  Attributes?: AttributeValueDto[] | null;
  ChangeAttributes?: AttributeValueDto[] | null;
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

export interface EnumItemDto {
  value: string | null;
  display_name: string | null;
  [other: string]: unknown;
}

/** An attribute set on a file. The value is wrapped; `_value` holds the plain value. */
export interface AttributeValueDto {
  name: string | null;
  display_name: string | null;
  value: { _value?: unknown } | string | number | boolean | null;
}

/** A searchable attribute, as the server lists it and as it must be sent back in a search. */
export interface SearchAttributeDto {
  Name: string;
  Context: string;
  Value: unknown;
  Operation: number;
  OperationName: string;
  Attribute: {
    Name: string;
    DisplayName: string | null;
    AttributeTypeName: string | null;
    IsEnum: boolean;
    IsTrueFalse: boolean;
    EnumItems: EnumItemDto[] | null;
    Info?: { enum_items: EnumItemDto[] | null } | null;
  };
  [other: string]: unknown;
}

export interface ContactDto {
  first_name: string | null;
  last_name: string | null;
}

export interface ContactDetailsDto extends ContactDto {
  id: EntityId;
  email: string | null;
  is_user: boolean;
  active: boolean;
  companies?: { id: EntityId; name: string | null }[] | null;
  attributes?: AttributeValueDto[] | null;
}

/** One entry in a file's history. */
export interface FileChangeDto {
  version: number;
  change_by: string | null;
  utc_change_time: string | null;
  change_type: number;
  file_change_data: { description: string | null } | null;
}

export interface FileHistoryDto extends Omit<Paged<never>, "Result"> {
  History: FileChangeDto[];
}

export interface ChangedFileDto {
  Id: EntityId;
  Name: string;
  ChangeTime: string | null;
  ChangeType: number;
  ParentFolderId: EntityId | null;
  ParentJobId: EntityId | null;
}

export interface IssuedFileSetTypeDto {
  type_id: EntityId;
  type_name: string | null;
  description: string | null;
  num_file_sets: number;
}

/** A file as issued file sets list it; the field names differ from FileDto. */
export interface IssuedFileDto {
  file_id: EntityId;
  file_name: string;
  version: number;
  path?: string | null;
}

export interface IssueDto {
  id: EntityId;
  issue_date: string | null;
  issued_by: ContactDto | null;
  issued_to: unknown[] | null;
  additional_note: string | null;
  transmittal_file_name: string | null;
  set_version: number;
}

export interface IssuedFileSetDto {
  id: EntityId;
  name: string;
  description: string | null;
  set_version: number;
  has_issues: boolean;
  created_date_utc: string | null;
  created_by: ContactDto | null;
  versions: { version: number; files: IssuedFileDto[] | null; issues: IssueDto[] | null }[] | null;
}

export interface IssueContactDto {
  contact: ContactDetailsDto | null;
}

export interface IssueDetailsDto {
  IssueID: EntityId;
  IssueSetID: EntityId;
  Files: { file_id: EntityId; file_name: string; version: number }[] | null;
  Notes: string | null;
  To: IssueContactDto[] | null;
  Cc: IssueContactDto[] | null;
  HasTransmittalFile: boolean;
  TransmittalFileName: string | null;
}

export interface TaskDto {
  id: EntityId;
  parent_item_id: EntityId | null;
  name: string;
  description: string | null;
  progress: number;
  priority: number;
  task_state_name: string | null;
  is_closed: boolean;
  due_date_utc: string | null;
  start_date_utc: string | null;
  task_path: string | null;
  task_type: { name: string | null } | null;
  AssignedContacts: ContactDto[] | null;
  children: TaskDto[] | null;
}
