import type { SynergyHttp } from "./http.js";
import type { JobDto, JobItemsDto, Paged } from "./types.js";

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
