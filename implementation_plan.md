# Implementation Plan: 12d Synergy MCP Server

Status: awaiting approval. No code is written until this plan is approved.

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
| Unofficial routes | Used only where no documented route exists; labelled "unofficial" in the tool description |
| Download | Saved to a local folder; the tool returns the path |
| Testing | Unit tests on recorded responses, plus a read-only live check run by hand |

## 3. Configuration

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `SYNERGY_URL` | yes | none | Server root, e.g. `https://example.12dsynergycloud.com` |
| `SYNERGY_TOKEN` | yes | none | Personal access token |
| `SYNERGY_ALLOW_MODIFY` | no | `false` | Registers the modify tools when `true` |
| `SYNERGY_DOWNLOAD_DIR` | no | `~/12dsynergy-downloads` | Where downloads are saved |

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
- **IDs are passed as the server's ID strings** (for example `93_1`), exactly as the API returns them.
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
| `synergy_list_file_search_attributes` | List the attributes that file search accepts | `GET /api/v1/attributes/getStandardFileSearchAttributes` | no |
| `synergy_search_files` | Search files by name and attribute filters | `POST /api/v1/files/search` | no |
| `synergy_download_file` | Save a file version to the download folder | `POST /api/v1/files/{id}/download` | yes |
| `synergy_list_tasks` | List or search tasks for a job | `POST /api/v1/tasks/search` | yes |

### Phase 2: modify (only when `SYNERGY_ALLOW_MODIFY=true`)

| Tool | Purpose | Route | Documented |
|---|---|---|---|
| `synergy_upload_file` | Upload a new file or a new version; chunked above 1 MB | `POST /files/upload`, or `initiateChunkUpload` / `uploadChunk` / `finalizeChunkUpload` | yes |
| `synergy_create_folder` | Create a folder | `POST /folders/create` | yes (body to confirm) |
| `synergy_create_task` | Create a task | `POST /tasks` | yes |
| `synergy_checkout_file` | Check out a file | `POST /files/{id}/checkout` | yes |
| `synergy_checkin_file` | Check in with a new version | upload route with the check-in fields | partly |
| `synergy_cancel_checkout` | Cancel a check-out | `POST /files/{id}/cancelCheckout` | yes (body to confirm) |
| `synergy_delete_file` | Soft-delete a file | `POST /files/delete` | yes (body to confirm) |
| `synergy_restore_file` | Restore a soft-deleted file | `POST /files/restore` | no |
| `synergy_delete_task` | Delete a task | to confirm from the docs | yes |

### Phase 3: later

Transmittals, issues, contacts, create a job, move and copy files, file history. Scoped in its own plan when phase 2 is done.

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
| File search body is not documented | Step 5 may take longer | Derive it from the web client scripts; confirm with a small read-only query |
| Unofficial routes can change between versions | A tool could break after a server upgrade | Label them unofficial; fail with a clear message; all calls sit in `client/` |
| Error format, rate limits and page-size limit are not documented | Unknown failure shapes | Observe during the live checks and record in fixtures; keep the page cap low |
| Tokens expire (set in days at creation) | The MCP stops working on expiry | Map 401 to a message that says the token may have expired |
| A token acts as its user, with no finer scopes | The MCP can do whatever that user can | Modify tools unregistered by default; purge never exposed |
| Publishing route | Needs setting up once | The `@geosynk` scope already exists on npm (`@geosynk/vsw-ui`); publish the same way, from a GitHub release with npm trusted publishing |
| Licence and use of the "12d Synergy" name | Affects going public | Decide when the repo is made public |

## 8. Tracking

- One GitHub issue per phase, opened with this plan when the phase is approved.
- Commits contain only task-owned files; nothing is pushed without approval.
- `.env` stays git-ignored; recorded fixtures have server names, user names and IDs replaced.
