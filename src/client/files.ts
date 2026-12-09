import type { SynergyHttp } from "./http.js";
import { toEntityId } from "./ids.js";
import type { FileDto, Paged, SearchAttributeDto } from "./types.js";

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

/** Unofficial route: the standard attributes that file search accepts. */
export function getStandardFileSearchAttributes(http: SynergyHttp): Promise<SearchAttributeDto[]> {
  return http.get<SearchAttributeDto[]>("/api/v1/attributes/getStandardFileSearchAttributes");
}

/** Unofficial route: custom attributes whose name contains `name`. */
export async function findCustomSearchAttributes(http: SynergyHttp, name: string): Promise<SearchAttributeDto[]> {
  return (
    (await http.get<SearchAttributeDto[] | null>("/api/v1/files/SearchAttributes", { name, context: "File" })) ?? []
  );
}

const sameName = (a: string | null | undefined, b: string) => (a ?? "").trim().toLowerCase() === b.trim().toLowerCase();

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
    Value: filter.value,
    Operation: SEARCH_OPERATORS[filter.operator],
    OperationName: filter.operator,
  };
}

/** Unofficial route: the search the 12d Synergy web client uses. */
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
      FileName: search.fileName ?? "",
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
