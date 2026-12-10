import type { SynergyHttp } from "./http.js";
import { toWritableEntityId } from "./server.js";
import type { EntityId, JobDto, JobItemsDto, Paged } from "./types.js";

export interface JobSearch {
  /** Matches anywhere in the job name. */
  name?: string | undefined;
  /** Matches the start of the job name. */
  quickSearchTerm?: string | undefined;
  page: number;
  pageSize: number;
}

export function searchJobs(http: SynergyHttp, search: JobSearch): Promise<Paged<JobDto>> {
  // The server fails with a 500 unless every one of these fields is present.
  return http.post<Paged<JobDto>>("/api/v1/jobs/search", {
    QuickSearchTerm: search.quickSearchTerm ?? "",
    Name: search.name ?? "",
    Page: search.page,
    PageSize: search.pageSize,
    Attributes: [],
  });
}

export function getJobItems(http: SynergyHttp, jobId: string): Promise<JobItemsDto> {
  return http.get<JobItemsDto>(`/api/v1/jobs/${encodeURIComponent(jobId)}/items`);
}

/** A job with the attributes set on it. */
export function getJob(http: SynergyHttp, jobId: string): Promise<JobDto> {
  return http.get<JobDto>(`/api/v1/jobs/${encodeURIComponent(jobId)}`, { retrieve_attributes: true });
}

/** A job attribute every job on this server carries, with its initial value and, for a choice, its allowed values. */
export interface JobAttributeDto {
  attribute_id: unknown;
  type: number;
  name: string;
  display_name: string | null;
  optional: boolean;
  value: { _value?: unknown; [other: string]: unknown } | null;
  enum_items: { value: string | null; display_name: string | null; enum_id: unknown }[] | null;
}

export function getSystemJobAttributes(http: SynergyHttp): Promise<JobAttributeDto[]> {
  return http.get<JobAttributeDto[]>("/api/v1/Attributes/getSystemJobAttributes", { get_initial: true });
}

const sameName = (a: string | null | undefined, b: string) => (a ?? "").trim().toLowerCase() === b.trim().toLowerCase();
const labelOf = (attribute: JobAttributeDto) => attribute.display_name ?? attribute.name;
const choicesOf = (attribute: JobAttributeDto) =>
  (attribute.enum_items ?? []).map((item) => item.display_name ?? item.value ?? "");

/**
 * Builds the attribute list a new job is created with: the server's system job attributes, each with the
 * value given for it or else its initial value. Throws when a name or a choice is unknown, or a required
 * attribute is left without a value, and says what is allowed.
 */
export function resolveJobAttributes(definitions: JobAttributeDto[], given: Record<string, string>) {
  for (const name of Object.keys(given)) {
    if (!definitions.some((attribute) => sameName(attribute.name, name) || sameName(attribute.display_name, name))) {
      throw new Error(`No job attribute is named "${name}". Job attributes: ${definitions.map(labelOf).join(", ")}.`);
    }
  }
  return definitions.map((attribute) => {
    const key = Object.keys(given).find(
      (name) => sameName(attribute.name, name) || sameName(attribute.display_name, name),
    );
    const wanted = key === undefined ? undefined : given[key];
    const choices = attribute.enum_items ?? [];
    let value = attribute.value;
    if (wanted !== undefined && choices.length > 0) {
      const choice = choices.find((item) => sameName(item.value, wanted) || sameName(item.display_name, wanted));
      if (!choice) {
        throw new Error(
          `"${wanted}" is not a value of the job attribute "${labelOf(attribute)}". Allowed values: ${choicesOf(attribute).join(", ")}.`,
        );
      }
      value = { _value: choice.value, enum_id: choice.enum_id };
    } else if (wanted !== undefined) {
      value = { _value: wanted };
    }
    const empty = value?._value === undefined || value._value === null || value._value === "";
    if (empty && !attribute.optional) {
      const allowed = choices.length > 0 ? ` Allowed values: ${choicesOf(attribute).join(", ")}.` : "";
      throw new Error(`The job attribute "${labelOf(attribute)}" is required. Give it in attributes.${allowed}`);
    }
    return { attribute_id: attribute.attribute_id, type: attribute.type, value };
  });
}

export interface NewJob {
  name: string;
  description: string;
  /** Omit to create a job at the top level. */
  parentJobId?: string | undefined;
  /** From resolveJobAttributes. */
  attributes: unknown[];
}

/** Creates a job that inherits its parent's permissions and file naming rules. */
export async function createJob(http: SynergyHttp, job: NewJob): Promise<EntityId> {
  return http.post<EntityId>("/api/v1/jobs/create", {
    JobName: job.name,
    JobDescription: job.description,
    ParentJobId: job.parentJobId ? await toWritableEntityId(http, job.parentJobId) : null,
    InheritsPermissions: true,
    InheritsFileNamingRules: true,
    AlwaysDisplayParent: false,
    IsDeleteLocked: false,
    HasCoverImage: false,
    Attributes: job.attributes,
    Categories: [],
    CaptureData: null,
    RuleSetId: -1,
  });
}
