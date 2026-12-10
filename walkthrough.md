# Walkthrough

Evidence below is command output from 2026-12-10. Live checks ran against a 12d Synergy 5.1 test server. Counts, sizes and IDs that
describe that server are replaced with `N` and placeholders.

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

`pnpm live-check 100_1` starts the built server over stdio, as an MCP client does, and calls every tool once.

```
tools: synergy_server_info, synergy_search_jobs, synergy_list_job_items, synergy_list_folder, synergy_get_file, synergy_download_file, synergy_list_file_search_attributes, synergy_search_files, synergy_list_tasks
server_info: version 5.1.x, modify tools off
search_jobs: N jobs, 3 returned, next page 2
list_job_items(100_1): N sub-jobs, N folders
list_folder(2000_1): N sub-folders, N files, keys id/name/sub_folders/updated
search_files(folder 2000_1, "pdf"): N files in N ms
search_files(+ Version > 1): N files
get_file + download_file(<file-id>): v1, N bytes saved under <download folder>
list_file_search_attributes: N standard, N custom
search_files(custom choice attribute #1 = its first value): N files
get_file(<file-id>): N attributes, N change attributes
list_tasks(100_1): N open tasks in N ms; repeat call N ms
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
| `LimitID` must be the object form (`_id`, `_server_id`, `IDString`), not just the string | `toEntityId` converts `100_1` and rejects anything else before a request is sent |
| An unfiltered search of a whole job did not finish in 60 seconds; a name search took 25 seconds | 120-second timeout; the tool description tells the model to narrow the search |
| The documented task search returned nothing for the test job | `synergy_list_tasks` uses the task list route instead |
| The task list route has no paging: a job with many tasks comes back as one large tree, which can take most of a minute | Tasks are flattened, kept for five minutes, and paged and filtered locally |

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

All nine tools were run against a real 12d Synergy 5.1 server. The seven file tools and `synergy_create_folder` ran
inside one scratch folder named by the server's owner. A task belongs to a job, not a folder, so with the owner's
agreement the two task tools created one task in the job and deleted it straight away.

Nine tools, registered only when `SYNERGY_ALLOW_MODIFY=true`: `synergy_upload_file`, `synergy_checkout_file`,
`synergy_checkin_file`, `synergy_cancel_checkout`, `synergy_delete_file`, `synergy_restore_file`,
`synergy_create_folder`, `synergy_create_task`, `synergy_delete_task`.

```
$ pnpm test
 Test Files  5 passed (5)
      Tests  61 passed (61)
```

### Live check (writes, real server, scratch folder only)

`pnpm live-modify-check <folder-id>` starts the built server with the flag on and works only inside the folder given.
File names are the script's own; the folder ID is replaced here.

```
$ pnpm live-modify-check <scratch-folder-id>
ok    list the scratch folder: 1 sub-folders, 1 files
ok    upload a new file: v1, checked out false, state None
ok    upload the same name again is refused: refused with ""mcp-live-check-<stamp>.txt" already exists in this folder (file <id>, version 1). Set new_version_if_exists to add a new version, or give another file_name."
ok    upload the same name as a new version: v2, checked out false, state None
ok    get the file: v2, checked out false, state None
ok    check out: v2, checked out true, state None
ok    check in: v3, checked out false, state None
ok    check out, then cancel: v3, checked out true, state None -> v3, checked out false, state None
ok    download the latest version: v3 contains "version 3"
ok    delete: plain listing: not listed; with deleted: v4, checked out false, state Deleted
ok    restore: v5, checked out false, state None
ok    delete again, to leave the folder clean: not listed
ok    create a sub-folder: <id>, listed in parent: true
skip  tasks (no --tasks <job-id> given)
live modify check passed
```

The first run failed on 6 of 13 steps. What it showed, and what changed:

| Seen on the first run | Cause | Change |
|---|---|---|
| Check-in and delete: "You can not ... a file that has been synchronized from another server!" | Routes that change data compare the `_server_guid` inside the ID object with the server's own. Read routes do not, which is why phase 1 never needed it | IDs in write requests now carry the GUID from `GET /api/server/getServerId`, fetched once |
| A second upload of the same name was accepted and became version 2, with `increase_version: false` | The server never refuses an existing name. The web client asks a naming service first and decides itself | The upload tool looks for the name in the folder first and refuses unless `new_version_if_exists` is true |
| Upload returns only `true` | The route gives no file ID | The tool looks the file up afterwards and returns `file_id` and `version` |

The task tools, run on their own (the job ID is replaced here):

```
$ pnpm live-modify-check <scratch-folder-id> --tasks <job-id> <task-type> --tasks-only
      task <id>, listed: type <task-type>, state <initial state>
ok    create a task
ok    delete the task: still listed: false
live modify check passed
```

Also observed: delete and restore each add a version to the file (v3 → v4 → v5 above).

Left on the server, all in the scratch folder: two test files marked deleted, and two empty sub-folders, since no tool
removes a folder.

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

- **IDs from another server.** On a multi-server installation, an item that came from another server cannot be
  changed through this server; the server says so. This was not tested, as the test installation has one server.
- **Chunked upload is not built.** The plan called for it above 1 MB; the web client uses the plain route for all
  files, so this does the same, with a 200 MB limit.
- **Task delete has no undo here.** The plan assumed delete and restore for files only; tasks have no restore tool.
- **Task creation covers the basics only:** no assignee, due date, priority or custom task attributes.
- **No attributes on upload.** Folders that require file attributes or change attributes will probably refuse the
  upload; the tool cannot set them yet.
- **Workflow prompts are not handled.** Where a folder's workflow asks for extra data on a change, the request omits it.

## Phase 3 (history, contacts, issued files, move and copy)

Tracks [issue #4](https://github.com/geosynk-lab/12dsynergy-mcp/issues/4).

Eight read tools: `synergy_get_job`, `synergy_get_file_history`, `synergy_list_changed_files`,
`synergy_search_contacts`, `synergy_get_contact`, `synergy_list_issued_file_sets`, `synergy_get_issued_file_set`,
`synergy_download_issue`. Four modify tools behind the flag: `synergy_move_file`, `synergy_copy_file`,
`synergy_rename_file`, `synergy_create_job`.

```
$ pnpm test
 Test Files  6 passed (6)
      Tests  78 passed (78)
```

### Live check, read-only (new lines only)

```
$ pnpm live-check <job-id>
get_job(<job-id>): N attributes
list_changed_files(<job-id>, last 7 days): N files in N ms
get_file_history(<file-id>): N changes, 3 returned
search_contacts("a"): N contacts, 3 returned
get_contact(<contact-id>): N companies, N attributes
list_issued_file_sets(<job-id>): 0 sets
live check passed
```

### Live check, writes in the scratch folder (new lines only)

```
$ pnpm live-modify-check <scratch-folder-id>
ok    copy within the folder under a new name
ok    copy to a name that exists is refused: refused with ""mcp-live-check-<stamp>-copy.txt" already exists in the destination folder (file <id>). Choose another name."
ok    rename the copy: now "mcp-live-check-<stamp>-renamed.txt", v2, checked out false, state None
ok    rename to another extension is refused without change_extension: refused
ok    move the copy into a new sub-folder: in sub-folder: true, v3, checked out false, state None
ok    history of the copy: v3 moved, v2 renamed, v1 copied
ok    delete the copy
live modify check passed
```

All 21 steps of that run passed, the 13 from phase 2 included.

### Live check, create job

One sub-job was created under the test job, with the server owner's agreement; the owner removes it by hand, since
the API has no route that deletes a job.

```
unknown choice refused: true
created <job-id> mcp-live-check-<stamp>
get_job: mcp-live-check-<stamp> | parent <parent-job-id> | attributes 4
listed under parent: true
```

The first attempt failed with "Job Type is required but not defined!".

### What the server taught us (phase 3)

| Seen | What it means | Handling |
|---|---|---|
| `GET files/getChangedFiles` answered "Object reference not set" for every spelling of the query string in the spec | The route reads its parameters from a JSON **body on a GET** | `fetch` refuses a body on GET, so `SynergyHttp.getWithBody` sends this one call through Node's own HTTP client |
| Contact search returned every match in one reply, hundreds for a single letter | The route has no paging | Paged locally, like the task list |
| A copy starts at version 1 with a "copied" entry; rename and move each add a version | The copy does not carry the source's history | Stated in the copy tool's description ("as a new file") |
| Create job with an empty attribute list: "Job Type is required but not defined!" | A job must carry the server's system job attributes; the web client loads them with their initial values and sends them all | The tool reads `Attributes/getSystemJobAttributes`, applies the values given by name, keeps initial values for the rest, and names any required attribute left empty |
| "Issues" and "transmittals" are one area of the API (`issued-files`) | An issue is a release of an issued file set; the transmittal is its cover document | Three tools: list sets, describe a set or issue, download |

### Methodology: a GET with a body

HTTP allows a body on GET but gives it no meaning, and the `fetch` standard forbids sending one. This server's
changed-files route nevertheless binds its model from the body. Rather than replace `fetch` everywhere, the HTTP class
takes a second, narrow sender used by `getWithBody` only; both senders share the same error mapping (`checked`), so a
401 or a timeout reads the same whichever path it took. In tests the second sender is pointed at the same fake as
`fetch`, so the test asserts the method and the body the server would see.

### Not done, or different from the plan (phase 3)

- **Issued file set tools not run on real data.** The test job has no issued file sets: listing returned 0 sets, so
  `synergy_get_issued_file_set` and `synergy_download_issue` are checked by unit tests against the spec's models only.
- **Create job covers system job attributes only.** No categories, templates or cover image, and an address-type
  attribute can only keep its initial value.
- **Left out on purpose:** issuing a file set (it emails contacts), editing contacts, companies and contact lists,
  editing issued file sets, batch move and copy, rolling a file back to an old version.
- **Left in the scratch folder by the live run:** three more test files marked deleted and two more sub-folders.

## End test in an MCP client

Run by the server's owner from an MCP client, with the modify flag off: the connection check, a job's folder list, a
file search in a folder, a file's history and download, and the files changed in the last week all returned correct
results, and the client reported that it had no upload tool. One defect came out of it:

| Seen | Cause | Change |
|---|---|---|
| A file search for `.pdf` returned nothing, while `pdf` found files | The server finds no file for a term that starts with a dot; `*.pdf` and `name.pdf` both work | A term that starts with a dot is sent with `*` in front; the tool description says `*` stands for any text |

A second run with `SYNERGY_ALLOW_MODIFY=true` showed the modify tools in the client, the connection check reporting
them on, and the `.pdf` search finding the files with the fix. From an MCP client session, a small file was then
uploaded to the scratch folder, renamed and deleted; its history read back as `v3 deleted, v2 renamed, v1 added`.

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
