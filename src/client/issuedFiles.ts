import type { SynergyHttp } from "./http.js";
import type { IssueDetailsDto, IssuedFileDto, IssuedFileSetDto, IssuedFileSetTypeDto } from "./types.js";

/**
 * Issued file sets: a set is a list of files, an issue is one dated release of it to named contacts,
 * and a transmittal is the cover document of an issue.
 */
const BASE = "/api/v1/issued-files";
const DOWNLOAD_TIMEOUT_MS = 10 * 60_000;
const part = encodeURIComponent;

export function getJobFileSetTypes(http: SynergyHttp, jobId: string): Promise<IssuedFileSetTypeDto[]> {
  return http.get<IssuedFileSetTypeDto[]>(`${BASE}/getJobFileSetTypes`, { job_id: jobId });
}

export function getIssuedFileSets(http: SynergyHttp, jobId: string, typeId: string): Promise<IssuedFileSetDto[]> {
  return http.get<IssuedFileSetDto[]>(`${BASE}/getIssuedFileSets`, { job_id: jobId, type_id: typeId });
}

/** A set with every version's files and issues. */
export function getIssuedFileSet(http: SynergyHttp, setId: string): Promise<IssuedFileSetDto> {
  return http.get<IssuedFileSetDto>(`${BASE}/getIssuedFileSet/${part(setId)}/true`);
}

export function getIssuedFileSetVersionFiles(http: SynergyHttp, setId: string, version: number) {
  return http.get<IssuedFileDto[]>(`${BASE}/getIssuedFileSetVersionFiles/${part(setId)}/${version}`);
}

export function getIssueDetails(http: SynergyHttp, issueId: string): Promise<IssueDetailsDto> {
  return http.get<IssueDetailsDto>(`${BASE}/getIssueDetails/${part(issueId)}`);
}

/** A zip of every file in an issue. */
export function downloadIssuedFiles(http: SynergyHttp, issueId: string, setId: string, includeTransmittal: boolean) {
  const path = `${BASE}/downloadIssuedFiles/${part(issueId)}/${part(setId)}/${includeTransmittal}`;
  return http.raw("GET", path, undefined, undefined, DOWNLOAD_TIMEOUT_MS);
}

export function downloadTransmittal(http: SynergyHttp, issueId: string, setId: string, fileName: string) {
  const path = `${BASE}/downloadTransmittalFile/${part(issueId)}/${part(setId)}/${part(fileName)}`;
  return http.raw("GET", path, undefined, undefined, DOWNLOAD_TIMEOUT_MS);
}
