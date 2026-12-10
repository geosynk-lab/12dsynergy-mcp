# Implementation Plan: 12d Synergy MCP Server

Status: phases 1 to 3 approved and built.

## 1. Goal

An MCP server that lets an AI client work with a 12d Synergy server. The user supplies the server URL and a personal access token; the MCP exposes jobs, folders, files, search and tasks as tools. Modifying actions are off unless the user turns them on.

## 2. Agreed decisions

| Area | Decision |
|---|---|
| Stack | TypeScript on Node 20+, official MCP TypeScript SDK |
| Transport | Local stdio only |
| Package | `@geosynk/12dsynergy-mcp`, run with `npx`; repo private until finished, then public |
| Auth | Personal access token only, `Authorization: Bearer <token>` |
| Write safety | Read-only by default; modify tools are not registered unless `SYNERGY_ALLOW_MODIFY=true` |
| Delete | Soft delete and restore only; purge is never exposed |
| Versions | v5 and later, one code path, version checked at startup |
| API reference | The server's own spec at `/api-docs/api/v1` (browsable at `/api-docs/ui/index`, without a token). It lists 286 routes; the help website describes only some of them |
| Download | Saved to a local folder; the tool returns the path |
| Testing | Unit tests on recorded responses, plus a read-only live check run by hand |

## 3. Configuration

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `SYNERGY_URL` | yes | none | Server root, e.g. `https://example.12dsynergycloud.com` |
| `SYNERGY_TOKEN` | yes | none | Personal access token |
| `SYNERGY_ALLOW_MODIFY` | no | `false` | Registers the modify tools when `true` |
| `SYNERGY_DOWNLOAD_DIR` | no | `~/12dsynergy-downloads` | Where downloads are saved |
| `SYNERGY_UPLOAD_DIR` | no | none | Limits uploads to files inside this folder |
| `SYNERGY_ALLOW_HTTP` | no | `false` | Allows an `http://` address; refused otherwise, except on localhost |

Startup behaviour:

1. Validate the variables; exit with a clear message if the URL or token is missing.
2. Call `GET /api/server/getVersion`. Exit with a clear message if the call fails (bad URL or token) or the version is below 5.
3. Register the read tools, then the modify tools only if the flag is `true`.

The token is never written to logs, tool output or error messages.

## 4. Architecture

```
src/
  index.ts            entry point: load config, version check, start stdio server
  config.ts           read and validate environment variables
  client/
    http.ts           one fetch wrapper: base URL, auth header, timeouts, error mapping
    jobs.ts           job endpoints
    folders.ts        folder endpoints
    files.ts          file endpoints (details, search, download, upload)
    tasks.ts          task endpoints
    server.ts         version and server id
    types.ts          response types (IDs, paging envelope, file, folder, job, task)
  tools/
    register.ts       registers read tools, and modify tools when allowed
    read/             one file per read tool
    modify/           one file per modify tool (phase 2)
  util/
    paging.ts         page caps and the "N of M" summary
    paths.ts          safe file names inside the download folder
tests/
  fixtures/           recorded responses, with identifying data removed
  *.test.ts
scripts/
  live-check.ts       read-only live check against a real server
```

Design rules:

- **All server calls go through `client/`.** Tools never build URLs. This is the seam that lets a later server version swap an endpoint without touching the tools.
- **Tools return compact, shaped results**, not raw API responses. Lists are capped at 25 items by default with the total count and the next page number.
- **IDs are passed as the server's ID strings** (for example `100_1`), exactly as the API returns them.
- **Errors are mapped to plain messages**: 401 (token invalid or expired), 403 (no permission), 404 (not found), anything else with the status and the server's message.

## 5. Tools

### Phase 1: read-only

| Tool | Purpose | Route | Documented |
|---|---|---|---|
| `synergy_server_info` | Confirm the connection; return server version | `GET /api/server/getVersion`, `getServerId` | yes |
| `synergy_search_jobs` | Find jobs by name, quick term or attributes | `POST /api/v1/jobs/search` | yes |
| `synergy_list_job_items` | List a job's sub-jobs and top-level folders | `GET /api/v1/jobs/{id}/items` | yes |
| `synergy_list_folder` | List a folder's sub-folders and files, paged | `GET /api/v1/folders/{id}/items`, `/files` | yes |
| `synergy_get_file` | File details, versions and attributes | `GET /api/v1/files/{id}?retrieve_attributes=true` | yes |
| `synergy_list_file_search_attributes` | List the attributes that file search accepts | `GET /api/v1/attributes/getStandardFileSearchAttributes`, `GET /api/v1/files/SearchAttributes` | server spec only |
| `synergy_search_files` | Search files by name and attribute filters | `POST /api/v1/files/search` | server spec only |
| `synergy_download_file` | Save a file version to the download folder | `POST /api/v1/files/{id}/download` | yes |
| `synergy_list_tasks` | List tasks for a job | `GET /api/v1/tasks/getTaskList` | yes |

### Phase 2: modify (only when `SYNERGY_ALLOW_MODIFY=true`)

Request bodies are taken from the server spec.

| Tool | Purpose | Route | Body (spec model) |
|---|---|---|---|
| `synergy_upload_file` | Upload a new file or a new version; chunked above 1 MB | `POST /files/upload`, or `initiateChunkUpload` / `uploadChunk/{session}/{n}` / `finalizeChunkUpload/{session}` | Multipart form: the file, plus `model` (`FileUploadModel`: operation, file name, ID, description, keep check-out, attributes) |
| `synergy_create_folder` | Create a folder | `POST /folders/create` | `CreateFolderModel`: job ID, parent folder ID, folder name, inheritance flags |
| `synergy_create_task` | Create a task | `POST /api/v1/tasks` | `TaskItemModel` |
| `synergy_checkout_file` | Check out a file | `POST /files/{id}/checkout` | none |
| `synergy_checkin_file` | Check in with a new version | upload route with a check-in `operation` | `FileUploadModel` |
| `synergy_cancel_checkout` | Cancel a check-out | `POST /files/{id}/cancelCheckout` | none |
| `synergy_delete_file` | Mark a file as deleted | `POST /files/delete` | `FileDeleteModel`: file ID, description |
| `synergy_restore_file` | Restore a deleted file | `POST /files/restore` | `FileRestoreModel`: file ID, folder ID, description |
| `synergy_delete_task` | Delete a task | `DELETE /api/v1/tasks?task_id=&description=` | none |

The `FileUploadModel.operation` values come from the web client: 0 add file, 3 check in file. A new version of an existing name is an add with `increase_version: true`.

Found on the real server: IDs in write requests must carry `_server_guid` (from `GET /api/server/getServerId`), and the server adds a version to an existing name whatever `increase_version` says, so the tool checks the folder first.

As built, upload uses the plain multipart route only, with a 200 MB limit; the chunked routes are not used. The web client uploads the same way.

### Phase 3: history, contacts, issued files, move and copy

Status: approved and built. Routes and models are from the server spec.

As built: `synergy_list_changed_files` works, but the server reads that route's parameters from the JSON body of a GET, which `fetch` cannot send, so `client/http.ts` has a second sender for it. `synergy_create_job` sends the server's system job attributes, because the server refuses a job without its required ones. Two issued file set tools are unit-tested only: the test job has no issued file sets.

In 12d Synergy, "issues" and "transmittals" are one area: an issued file set is a list of files, each issue of it is a dated release, and a transmittal is the cover document of an issue.

Read-only (always registered):

| Tool | Purpose | Route | State |
|---|---|---|---|
| `synergy_get_job` | A job's details and its attributes | `GET /jobs/{id}?retrieve_attributes=true` | probed |
| `synergy_get_file_history` | A file's changes: version, who, when, description, paged | `GET /files/{id}/history` | probed |
| `synergy_list_changed_files` | Files changed since a date in a job or folder, paged | `GET /files/getChangedFiles` | answered with an error on the first try; parameters to be worked out |
| `synergy_search_contacts` | Find contacts by text, optionally users only | `GET /Contacts/simpleSearch` | probed; returns every match at once, so paged locally |
| `synergy_get_contact` | A contact's details, attributes and companies | `GET /Contacts/{id}` | spec only |
| `synergy_list_issued_file_sets` | A job's issued file sets, by type | `GET /issued-files/getJobFileSetTypes`, `getIssuedFileSets` | first route probed |
| `synergy_get_issued_file_set` | One set: its issues, and the files of a set version | `getIssuedFileSet`, `getIssuedFileSetVersionFiles`, `getIssueDetails` | spec only |
| `synergy_download_issue` | Save an issue's files as a zip, or its transmittal, to the download folder | `downloadIssuedFiles`, `downloadTransmittalFile` | spec only |

Modify (only when `SYNERGY_ALLOW_MODIFY=true`):

| Tool | Purpose | Route | Body (spec model) |
|---|---|---|---|
| `synergy_move_file` | Move a file to another folder | `POST /files/move` | `FileCopyMoveModel` |
| `synergy_copy_file` | Copy a file to a folder, optionally under a new name | `POST /files/copy` | `FileCopyMoveModel` |
| `synergy_rename_file` | Rename a file | `POST /files/rename` | `FileRenameModel` |
| `synergy_create_job` | Create a job or sub-job | `POST /jobs/create` | `JobCreateModel` |

Left out on purpose:

- **Issuing a file set** (`issueFileSet`). It emails files to contacts outside the organisation and cannot be taken back.
- **Creating or editing contacts, companies and contact lists.** They are shared across all jobs.
- **Creating or editing issued file sets**, batch move and copy, and rolling a file back to an old version.

Open points:

- The spec has no route that deletes a job, so a job made by `synergy_create_job` stays. Its live check needs a parent job you name, and leaves one sub-job behind.
- Move, copy and rename are checked live inside the scratch folder only.
- A folder whose workflow or naming rules ask for extra data may refuse these changes, as with upload.

Steps:

1. Read tools for job details, file history and changed files. Verify: unit tests; live read check.
2. Contact tools. Verify: unit tests; live read check, printing counts only.
3. Issued file set tools and download. Verify: unit tests; live read check on a job that has a set.
4. Move, copy, rename. Verify: unit tests; live modify check in the scratch folder.
5. Create job. Verify: unit tests; live only if you name a parent job.
6. README, walkthrough, issue comment, commit.

## 6. Steps

### Phase 1

1. **Scaffold.** Follow the `geosynk-lab/vsw-ui` conventions: pnpm, tsup build, Vitest, ESLint, Prettier, strict `tsconfig.json`, a CI workflow, and `package.json` with the scoped name and a `bin` entry. Check the current MCP SDK version and API in its docs before writing against it.
   - Verify: `pnpm build` and `pnpm test` both pass on the empty project.
2. **Config and HTTP client.** `config.ts`, `client/http.ts`, `client/server.ts`, startup version check.
   - Verify: unit tests for missing variables, 401, version below 5; live `synergy_server_info` returns the version.
3. **Jobs and folders.** `synergy_search_jobs`, `synergy_list_job_items`, `synergy_list_folder`, with the paging cap.
   - Verify: unit tests on recorded responses; live check walks from a job to a folder listing.
4. **Files.** `synergy_get_file`, `synergy_download_file` with safe file names inside the download folder.
   - Verify: unit tests including a file name that tries to escape the folder; live download of one small file.
5. **File search.** Work out the `files/search` request body from the web client scripts and a small read-only query, then build `synergy_list_file_search_attributes` and `synergy_search_files`.
   - Verify: unit tests; live search by name and by one attribute returns expected files.
6. **Tasks.** `synergy_list_tasks`.
   - Verify: unit tests; live list for one job.
7. **End-to-end and docs.** Run the server in a real MCP client; README with install, configuration and the tool list; `walkthrough.md` with the raw evidence and a Methodology section.
   - Verify: every phase 1 tool called once from the client; modify tools confirmed absent.

### Phase 2

Planned in detail after phase 1 is accepted. All write testing runs only inside a scratch job you name at that point.

## 7. Risks and open items

| Item | Effect | Handling |
|---|---|---|
| File search is not on the help website | Resolved | The body is `FileSearchModel` in the server spec, confirmed by live searches |
| Routes can change between server versions | A tool could break after a server upgrade | Fail with a clear message; all calls sit in `client/`; the server spec can be read to see what a version supports |
| Error format, rate limits and page-size limit are not documented | Unknown failure shapes | Observe during the live checks and record in fixtures; keep the page cap low |
| Tokens expire (set in days at creation) | The MCP stops working on expiry | Map 401 to a message that says the token may have expired |
| A token acts as its user, with no finer scopes | The MCP can do whatever that user can | Modify tools unregistered by default; purge never exposed |
| Publishing route | Needs setting up once | The `@geosynk` scope already exists on npm (`@geosynk/vsw-ui`); publish the same way, from a GitHub release with npm trusted publishing |
| Licence and use of the "12d Synergy" name | Affects going public | Decide when the repo is made public |

## 8. Tracking

- One GitHub issue per phase, opened with this plan when the phase is approved.
- Commits contain only task-owned files; nothing is pushed without approval.
- `.env` stays git-ignored; recorded fixtures have server names, user names and IDs replaced.
