import type { SynergyHttp } from "./http.js";
import { toEntityId } from "./ids.js";
import { toWritableEntityId } from "./server.js";
import type { ChangedFileDto, EnumItemDto, FileDto, FileHistoryDto, Paged, SearchAttributeDto } from "./types.js";

const DOWNLOAD_TIMEOUT_MS = 10 * 60_000;

export function getFile(http: SynergyHttp, fileId: string): Promise<FileDto> {
  return http.get<FileDto>(`/api/v1/files/${encodeURIComponent(fileId)}`, { retrieve_attributes: true });
}

/** Returns the response whose body is the file's bytes. The API uses POST for downloads. */
export function downloadFile(http: SynergyHttp, fileId: string, version: number): Promise<Response> {
  return http.raw(
    "POST",
    `/api/v1/files/${encodeURIComponent(fileId)}/download`,
    { version, with_references: false },
    undefined,
    DOWNLOAD_TIMEOUT_MS,
  );
}

// File search can take tens of seconds on a large job.
const SEARCH_TIMEOUT_MS = 120_000;

/** Values of the server's search operation enum. */
export const SEARCH_OPERATORS = {
  "=": 0,
  "<": 1,
  "<=": 2,
  ">": 3,
  ">=": 4,
  "!=": 5,
  starts_with: 7,
  ends_with: 8,
  contains: 9,
  not_contains: 10,
} as const;
export type SearchOperator = keyof typeof SEARCH_OPERATORS;

/** Values of the server's "limit search to" enum. */
const SCOPE = { job: 1, jobRecursive: 2, folder: 3, folderRecursive: 4 } as const;

export interface FileSearchFilter {
  attribute: string;
  operator: SearchOperator;
  value: string | number | boolean;
}

export interface FileSearch {
  scope: "job" | "folder";
  scopeId: string;
  recursive: boolean;
  fileName?: string | undefined;
  contents?: string | undefined;
  filters: FileSearchFilter[];
  includeDeleted: boolean;
  page: number;
  pageSize: number;
}

/** The server's numeric codes for the two kinds of file attribute. */
const ATTRIBUTE_CONTEXT = { file: 8, fileChange: 16 } as const;

/** The standard attributes that file search accepts (date added, version, checked out, ...). */
export function getStandardFileSearchAttributes(http: SynergyHttp): Promise<SearchAttributeDto[]> {
  return http.get<SearchAttributeDto[]>("/api/v1/attributes/getStandardFileSearchAttributes");
}

/** Custom file attributes and file change attributes whose name starts with `name` (all of them when empty). */
export async function findCustomSearchAttributes(http: SynergyHttp, name: string): Promise<SearchAttributeDto[]> {
  const lookups = Object.values(ATTRIBUTE_CONTEXT).map((context) =>
    http.get<SearchAttributeDto[] | null>("/api/v1/files/SearchAttributes", { name, context }),
  );
  return (await Promise.all(lookups)).flatMap((found) => found ?? []);
}

export function enumItemsOf(attribute: SearchAttributeDto): EnumItemDto[] {
  const direct = attribute.Attribute.EnumItems ?? [];
  return direct.length > 0 ? direct : (attribute.Attribute.Info?.enum_items ?? []);
}

const sameName = (a: string | null | undefined, b: string) => (a ?? "").trim().toLowerCase() === b.trim().toLowerCase();

/** A choice attribute is searched by its choice record, not by the choice's text. */
function resolveValue(definition: SearchAttributeDto, filter: FileSearchFilter): unknown {
  const choices = enumItemsOf(definition);
  if (choices.length === 0 || typeof filter.value !== "string") return filter.value;
  const wanted = filter.value;
  const choice = choices.find((item) => sameName(item.value, wanted) || sameName(item.display_name, wanted));
  if (!choice) {
    const allowed = choices.map((item) => item.display_name ?? item.value).join(", ");
    throw new Error(`"${wanted}" is not a value of the attribute "${filter.attribute}". Allowed values: ${allowed}.`);
  }
  return choice;
}

async function resolveFilter(http: SynergyHttp, standard: SearchAttributeDto[], filter: FileSearchFilter) {
  const matches = (attribute: SearchAttributeDto) =>
    sameName(attribute.Name, filter.attribute) ||
    sameName(attribute.Attribute.DisplayName, filter.attribute) ||
    sameName(attribute.Attribute.Name, filter.attribute);
  const definition = standard.find(matches) ?? (await findCustomSearchAttributes(http, filter.attribute)).find(matches);
  if (!definition) {
    throw new Error(
      `No searchable attribute is named "${filter.attribute}". Use synergy_list_file_search_attributes to see the names.`,
    );
  }
  return {
    ...definition,
    Value: resolveValue(definition, filter),
    Operation: SEARCH_OPERATORS[filter.operator],
    OperationName: filter.operator,
  };
}

/** Searches files within one job or one folder. */
/**
 * The server finds no file for a term that starts with a dot, such as ".pdf", but does for "*.pdf".
 * So a bare extension is sent with the wildcard in front.
 */
function fileNameTerm(fileName: string | undefined): string {
  const term = (fileName ?? "").trim();
  return term.startsWith(".") ? `*${term}` : term;
}

export async function searchFiles(http: SynergyHttp, search: FileSearch): Promise<Paged<FileDto>> {
  const standard = search.filters.length > 0 ? await getStandardFileSearchAttributes(http) : [];
  const attributes = await Promise.all(search.filters.map((filter) => resolveFilter(http, standard, filter)));
  const limit =
    search.scope === "job"
      ? search.recursive
        ? SCOPE.jobRecursive
        : SCOPE.job
      : search.recursive
        ? SCOPE.folderRecursive
        : SCOPE.folder;
  const response = await http.raw(
    "POST",
    "/api/v1/files/search",
    undefined,
    {
      Page: search.page,
      PageSize: search.pageSize,
      FileName: fileNameTerm(search.fileName),
      Contents: search.contents ?? "",
      Attributes: attributes,
      LimitSearchTo: limit,
      LimitID: toEntityId(search.scopeId),
      ShowDeletedFiles: search.includeDeleted,
    },
    SEARCH_TIMEOUT_MS,
  );
  return (await response.json()) as Paged<FileDto>;
}

const UPLOAD_TIMEOUT_MS = 10 * 60_000;

/** The server's upload operation codes. */
const UPLOAD_OPERATION = { addFile: 0, checkInFile: 3 } as const;

export interface CheckoutResult {
  Success: boolean;
  File: FileDto | null;
}

export function checkoutFile(http: SynergyHttp, fileId: string): Promise<CheckoutResult> {
  return http.post<CheckoutResult>(`/api/v1/files/${encodeURIComponent(fileId)}/checkout`);
}

export function cancelCheckout(http: SynergyHttp, fileId: string): Promise<boolean> {
  return http.post<boolean>(`/api/v1/files/${encodeURIComponent(fileId)}/cancelCheckout`);
}

/** Marks a file as deleted. It stays on the server and can be restored. */
export async function deleteFile(http: SynergyHttp, fileId: string, description: string): Promise<boolean> {
  return http.post<boolean>("/api/v1/files/delete", { id: await toWritableEntityId(http, fileId), description });
}

export async function restoreFile(
  http: SynergyHttp,
  fileId: string,
  folderId: string,
  description: string,
): Promise<boolean> {
  return http.post<boolean>("/api/v1/files/restore", {
    id: await toWritableEntityId(http, fileId),
    folder_id: await toWritableEntityId(http, folderId),
    description,
  });
}

export interface Upload {
  content: Blob;
  fileName: string;
  description: string;
  lastModified: Date;
}

function upload(http: SynergyHttp, upload: Upload, model: Record<string, unknown>): Promise<boolean> {
  const form = new FormData();
  form.append("file", upload.content, upload.fileName);
  form.append(
    "model",
    JSON.stringify({
      ...model,
      file_name: upload.fileName,
      description: upload.description,
      last_modified_time: upload.lastModified.toISOString(),
    }),
  );
  return http.postForm<boolean>("/api/v1/files/upload", form, UPLOAD_TIMEOUT_MS);
}

/** Adds a file to a folder. With `newVersionIfExists`, a file of the same name gets a new version instead. */
export async function addFile(
  http: SynergyHttp,
  folderId: string,
  file: Upload,
  newVersionIfExists: boolean,
): Promise<boolean> {
  return upload(http, file, {
    operation: UPLOAD_OPERATION.addFile,
    id: await toWritableEntityId(http, folderId),
    keep_check_out: false,
    increase_version: newVersionIfExists,
  });
}

/** Checks in new content for a file that is checked out. */
export async function checkInFile(
  http: SynergyHttp,
  fileId: string,
  file: Upload,
  keepCheckedOut: boolean,
): Promise<boolean> {
  return upload(http, file, {
    operation: UPLOAD_OPERATION.checkInFile,
    id: await toWritableEntityId(http, fileId),
    keep_check_out: keepCheckedOut,
  });
}

/** The server's file change type codes, as a file's history and the changed-files list report them. */
export const FILE_CHANGE_TYPES = [
  "none",
  "added",
  "changed",
  "deleted",
  "moved",
  "renamed",
  "replicated",
  "restored",
  "copied",
  "attributes changed",
] as const;

export function getFileHistory(http: SynergyHttp, fileId: string, page: number, pageSize: number) {
  return http.get<FileHistoryDto>(`/api/v1/files/${encodeURIComponent(fileId)}/history`, {
    retrieve_attributes: false,
    page,
    page_size: pageSize,
  });
}

export interface ChangedFilesQuery {
  /** Give a job or a folder. */
  jobId?: string | undefined;
  folderId?: string | undefined;
  since: Date;
  recursive: boolean;
  page: number;
  pageSize: number;
}

const CHANGED_FILES_TIMEOUT_MS = 120_000;

/** Files changed since a moment. The server reads this route's parameters from the body of a GET. */
export function getChangedFiles(http: SynergyHttp, query: ChangedFilesQuery): Promise<Paged<ChangedFileDto>> {
  return http.getWithBody<Paged<ChangedFileDto>>(
    "/api/v1/files/getChangedFiles",
    {
      StartDateTime: query.since.toISOString(),
      IsRecursive: query.recursive,
      JobId: query.jobId ? toEntityId(query.jobId) : null,
      FolderId: query.folderId ? toEntityId(query.folderId) : null,
      Page: query.page,
      PageSize: query.pageSize,
    },
    CHANGED_FILES_TIMEOUT_MS,
  );
}

export interface Relocation {
  fileId: string;
  folderId: string;
  /** Name in the destination; the file's present name when it is not being renamed. */
  name: string;
  description: string;
}

async function relocationBody(http: SynergyHttp, change: Relocation) {
  return {
    id: await toWritableEntityId(http, change.fileId),
    folder_id: await toWritableEntityId(http, change.folderId),
    new_name: change.name,
    description: change.description,
    restore_if_deleted: false,
  };
}

export async function moveFile(http: SynergyHttp, change: Relocation): Promise<boolean> {
  const body = { ...(await relocationBody(http, change)), copy_to_new_version: false };
  return http.post<boolean>("/api/v1/files/move", body);
}

export async function copyFile(http: SynergyHttp, change: Relocation): Promise<boolean> {
  const body = { ...(await relocationBody(http, change)), copy_to_new_version: false };
  return http.post<boolean>("/api/v1/files/copy", body);
}

/** Renames a file within its folder. `changeExtension` must be true when the new name has another extension. */
export async function renameFile(http: SynergyHttp, change: Relocation, changeExtension: boolean): Promise<boolean> {
  const body = { ...(await relocationBody(http, change)), change_extension: changeExtension };
  return http.post<boolean>("/api/v1/files/rename", body);
}
