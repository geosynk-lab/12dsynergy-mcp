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

export interface NewJob {
  name: string;
  description: string;
  /** Omit to create a job at the top level. */
  parentJobId?: string | undefined;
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
    Attributes: [],
    Categories: [],
    CaptureData: null,
    RuleSetId: -1,
  });
}
