# Walkthrough

Evidence below is raw command output from 2026-12-10. Live checks ran against a 12d Synergy 5.1.7.956 test server.

## Phase 1 (read-only tools)

Tracks [issue #1](https://github.com/geosynk-lab/12dsynergy-mcp/issues/1).

### What was built

Nine tools, none of which can change the 12d Synergy server:

`synergy_server_info`, `synergy_search_jobs`, `synergy_list_job_items`, `synergy_list_folder`, `synergy_get_file`,
`synergy_download_file`, `synergy_list_file_search_attributes`, `synergy_search_files`, `synergy_list_tasks`.

## Evidence

### Static checks and unit tests

```
$ pnpm typecheck
$ tsc --noEmit
$ pnpm lint
$ eslint .
$ pnpm test
 Test Files  4 passed (4)
      Tests  42 passed (42)
$ pnpm build
ESM ⚡️ Build success in 20ms
```

### Live check (read-only, real server)

`pnpm live-check 93_1` starts the built server over stdio, as an MCP client does, and calls every tool once.

```
tools: synergy_server_info, synergy_search_jobs, synergy_list_job_items, synergy_list_folder, synergy_get_file, synergy_download_file, synergy_list_file_search_attributes, synergy_search_files, synergy_list_tasks
server_info: version 5.1.7.956, modify tools off
search_jobs: 184 jobs, 3 returned, next page 2
list_job_items(93_1): 0 sub-jobs, 19 folders
list_folder(327999_1): 16 sub-folders, 0 files, keys id/name/sub_folders/updated
search_files(folder 327999_1, "pdf"): 7 files in 1867 ms
search_files(+ Version > 1): 3 files
get_file + download_file(7334439_1): v1, 83806 bytes saved under <download folder>
list_file_search_attributes: 19 standard, 173 custom
search_files(custom choice attribute #1 = its first value): 23 files
get_file(5440162_1): 7 attributes, 0 change attributes
list_tasks(93_1): 28 open tasks in 37508 ms; repeat call 1 ms
live check passed
```

## What the real server taught us

These were found by calling the server and by reading the API spec the server publishes at `/api-docs/api/v1`
(browsable at `/api-docs/ui/index`). The help website describes only part of that spec.

| Finding | What the code does about it |
|---|---|
| Job search returns a 500 error unless every body field is present, even empty ones | `searchJobs` always sends all five fields |
| An unknown job ID returns an empty listing with status 200, not 404 | Nothing; the tool reports an empty job |
| The folder "items" route includes deleted files; the "files" route can hide them | `synergy_list_folder` takes sub-folders from one and files from the other, hiding deleted files by default |
| File search is missing from the help website but is in the server spec as `FileSearchModel`: `FileName`, `Contents`, `Attributes`, `LimitSearchTo` (1 job, 2 job and sub-jobs, 3 folder, 4 folder and sub-folders), `LimitID`, `ShowDeletedFiles`, `Page`, `PageSize` | `searchFiles` builds exactly this |
| The custom attribute lookup takes a numeric context (8 file attributes, 16 file change attributes) and matches the start of the name. Sending the word "File" silently returns job, folder and contact attributes instead | `findCustomSearchAttributes` queries contexts 8 and 16. An earlier version sent "File"; reading the spec exposed the bug |
| A choice attribute is filtered by its choice record, not by the choice's text | The filter value is matched to a choice by text; an unknown value is refused with the list of allowed values |
| A file's attribute values are wrapped as `{ _value, enum_id, value_id }` | `synergy_get_file` returns plain name and value pairs |
| The API browser and its spec are public, and return an error when a token is sent | The spec was read without a token |
| File search needs a scope; without `LimitID` it returns a 500 error | The tool requires exactly one of `job_id` or `folder_id` |
| `LimitID` must be the object form (`_id`, `_server_id`, `IDString`), not just the string | `toEntityId` converts `93_1` and rejects anything else before a request is sent |
| An unfiltered search of a whole job did not finish in 60 seconds; a name search took 25 seconds | 120-second timeout; the tool description tells the model to narrow the search |
| The documented task search returned nothing for the test job | `synergy_list_tasks` uses the task list route instead |
| The task list route has no paging: one job returned 1,017 tasks as an 11 MB tree in about 40 seconds | Tasks are flattened, kept for five minutes, and paged and filtered locally |

## Methodology

### What an MCP server is

An MCP server is a small program that an AI client starts and talks to over a pipe (standard input and output). It
announces a list of tools, each with a name, a description and an input schema. The model reads those, decides to call
one, and the client sends the call down the pipe. The server does the work and sends text back. Nothing else connects
the model to 12d Synergy: the model can do exactly what the tool list allows.

That is why the safety rule in this project is about the tool list. A modify tool that is never registered is absent
from the announcement, so the model cannot call it, be talked into calling it, or call it by accident. A tool that is
registered but refuses at run time is a weaker guarantee, because it depends on the refusal being right every time.

### Three layers, one direction

```
tools/   what the model sees: names, descriptions, input rules, compact results
client/  what the server needs: URLs, request bodies, response types
http.ts  the single place that sends a request
```

Each layer only calls the one below it. A tool never builds a URL, and `http.ts` knows nothing about jobs. This is
what makes "support a newer server version later" a small change: if version 6 moves a route, one function in
`client/` changes and every tool keeps working.

### Why results are reshaped

A single job record from the server is about 60 fields, most of them internal. A model pays for every token it reads
and gets worse at finding the useful part as the noise grows. Each tool therefore returns a compact view (ID, name,
path, a few counts) and a page summary (`total_items`, `next_page`). The model gets enough to choose its next call and
is told how much more exists.

### Treating server data as untrusted

Two inputs are not under our control: IDs the model supplies, and file names the server returns.

- Every ID is passed through `encodeURIComponent` before it enters a URL, so `../../admin` stays one path segment.
- A downloaded file's name is reduced to its last segment, on both `/` and `\`, and the final path is checked to be a
  direct child of the download folder. A file named `../../.ssh/authorized_keys` is saved as `authorized_keys` inside
  the download folder. Each download gets its own `<file id>_v<version>` sub-folder so two files with the same name
  never overwrite each other.

### Errors as answers

A tool that throws ends the call with a protocol error the model cannot reason about. Instead every tool body runs
inside `toolResult`, which turns a failure into a normal result flagged `isError` with a plain sentence: the token may
have expired, you lack permission, the ID is malformed. The model can then explain the problem or try something else.
The token itself never appears in any message; a test checks this.

### How the tests work

Unit tests replace only `fetch`. Everything above it is real: the tests start the actual MCP server in memory, connect
an actual MCP client, and call tools the way a model would. So they check the input rules, the request sent to the
server and the text the model receives, with no network. The live check then runs the same tools against a real server
to catch what recorded shapes cannot: the differences between the documentation and the server.

## Phase 2 (modify tools)

Tracks [issue #3](https://github.com/geosynk-lab/12dsynergy-mcp/issues/3).

**None of these tools has been run against a real server.** No scratch job was named for write testing, so the only
evidence is unit tests that check the exact request each tool sends. The requests were built from the server spec and
from how the web client makes the same calls.

Nine tools, registered only when `SYNERGY_ALLOW_MODIFY=true`: `synergy_upload_file`, `synergy_checkout_file`,
`synergy_checkin_file`, `synergy_cancel_checkout`, `synergy_delete_file`, `synergy_restore_file`,
`synergy_create_folder`, `synergy_create_task`, `synergy_delete_task`.

```
$ pnpm test
 Test Files  5 passed (5)
      Tests  59 passed (59)
```

Starting the built server and listing its tools, with no tool calls:

```
SYNERGY_ALLOW_MODIFY=false: 9 tools, 0 modify tools
SYNERGY_ALLOW_MODIFY=true: 18 tools, 9 modify tools
```

### How the write requests were worked out

| Action | Source | Request |
|---|---|---|
| Upload | Web client upload code; spec `FileUploadModel` | Multipart form: `file`, and `model` as JSON with `operation: 0`, `id` = the folder, `file_name`, `description`, `increase_version` |
| Check in | Web client check-in dialog | Same route, `operation: 3`, `id` = the file, `keep_check_out` |
| Check out, cancel | Spec and web client | `POST files/{id}/checkout`, `POST files/{id}/cancelCheckout`, no body |
| Delete, restore | Spec `FileDeleteModel`, `FileRestoreModel` | `id`, `description`; restore also needs `folder_id`, read from the file record |
| Create folder | Spec `CreateFolderModel` | Job, parent folder, name, inheritance flags all on |
| Create task | Help website example; task types and initial states read live | Name, description, job, task type, first initial state |
| Delete task | Web client | `DELETE tasks?task_id=&description=` |

### Methodology: the flag

`registerTools` registers the read tools, then returns early unless `allowModify` is true. The modify tools are never
handed to the MCP server object, so they are missing from the tool list the client receives, and a call to one is
rejected by the MCP library as an unknown tool before any of this project's code runs. A unit test checks both: the
names are absent, and a direct call makes no request to the server.

Three more choices limit damage when the flag is on:

- **No purge.** No code path calls the purge route; a test asserts that no tool name or request mentions it.
- **Deletes are described.** Each delete needs a reason, which the server records, and the file delete result names
  the tool that undoes it.
- **Uploads are checked locally first.** The path must be absolute, exist, be a regular file and be under 200 MB
  before any request is made.

### Not done, or different from the plan (phase 2)

- **No live verification**, as above. Until a write is tried on a real server, treat every modify tool as unproven.
- **Chunked upload is not built.** The plan called for it above 1 MB; the web client uses the plain route for all
  files, so this does the same, with a 200 MB limit.
- **Task delete has no undo here.** The plan assumed delete and restore for files only; tasks have no restore tool.
- **Task creation covers the basics only:** no assignee, due date, priority or custom task attributes.
- **No attributes on upload.** Folders that require file attributes or change attributes will probably refuse the
  upload; the tool cannot set them yet.
- **Workflow prompts are not handled.** Where a folder's workflow asks for extra data on a change, the request omits it.

## Not done, or different from the plan (phase 1)

- **Custom attribute filters:** checked live for a standard attribute (`Version`) and one custom choice attribute.
  Text, date, yes/no and contact attributes use the same mechanism but were not run.
- **File change attributes:** returned by `synergy_get_file`, but the file checked had none, so that part is unconfirmed.
- **Attributes in search results:** the spec has a `RetrieveAttributes` flag for file search. One trial returned no
  attributes, so search and folder listings do not include them; use `synergy_get_file` for a file's attributes.
- **Filter operators:** `=` and `>` were checked live; the others use the same mechanism but were not run.
- **Content search (`contents`):** passed through to the server; not checked live.
- **Recorded fixtures:** the plan called for recorded responses. The tests use small hand-written records in the same
  shape instead, so no server data is stored in the repo.
- **TypeScript 6 instead of 7:** the linter does not support 7 yet.
- **Run in a real MCP client:** the live check drives the server over stdio with the MCP SDK's client. It has not yet
  been added to Claude or another AI client by hand.
