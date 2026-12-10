<p align="center">
  <a href="https://geosynk.com.au/" target="_blank" rel="noopener noreferrer">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/geosynk-lab/12dsynergy-mcp/main/assets/geosynk-logo-dark.svg" />
      <img src="https://raw.githubusercontent.com/geosynk-lab/12dsynergy-mcp/main/assets/geosynk-logo-light.svg" alt="Geosynk" width="380" />
    </picture>
  </a>
</p>

# @geosynk/12dsynergy-mcp

[![npm](https://img.shields.io/npm/v/@geosynk/12dsynergy-mcp.svg)](https://www.npmjs.com/package/@geosynk/12dsynergy-mcp)
[![CI](https://github.com/geosynk-lab/12dsynergy-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/geosynk-lab/12dsynergy-mcp/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![Maintained by Geosynk](https://img.shields.io/badge/maintained%20by-Geosynk-f47c22.svg)](https://geosynk.com.au/)
[![12d Synergy REST API](https://img.shields.io/badge/12d%20Synergy-REST%20API-0078d4.svg)](https://help.12dsynergy.com/docs/restapi)

<a href="https://www.12dsynergy.com/" target="_blank" rel="noopener noreferrer"><img src="https://raw.githubusercontent.com/geosynk-lab/12dsynergy-mcp/main/assets/12dsynergy.png" alt="12d Synergy" width="56" align="left" /></a>

An MCP server for [12d Synergy](https://www.12dsynergy.com/). Give it your server URL and a personal access token, and
an AI client (Claude, Cursor, Copilot and others) can browse jobs and folders, search files, download them and read
tasks, contacts and issued file sets. Anything that changes data is off until you turn it on.

> **Status:** published on npm. Every tool has been run against a 12d Synergy 5.1 server, except two issued file set
> tools (`synergy_get_issued_file_set`, `synergy_download_issue`), which are unit-tested only.
> See [implementation_plan.md](implementation_plan.md) and [walkthrough.md](walkthrough.md).

- **Read-only by default:** modify tools do not exist for the AI client unless you set one flag.
- **Runs on your machine:** the token stays in your own MCP client configuration.
- **Not an official 12d product:** built and maintained by Geosynk on the 12d Synergy REST API. "12d" and
  "12d Synergy" and the 12d Synergy logo are trademarks of 12d Solutions Pty Ltd, used here only to say what this
  server connects to.

---

## 🚀 Install

You need Node 20 or later, a 12d Synergy server on version 5 or later, and a [personal access token](#getting-a-token).
There is nothing to download first: your MCP client starts the server with `npx`.

### Claude Code

```bash
claude mcp add 12dsynergy \
  -e SYNERGY_URL=https://your-server.12dsynergycloud.com \
  -e SYNERGY_TOKEN=your-personal-access-token \
  -- npx -y @geosynk/12dsynergy-mcp
```

### Claude Desktop, Cursor and other clients

Add the server to the client's MCP configuration file, then restart the client:

```json
{
  "mcpServers": {
    "12dsynergy": {
      "command": "npx",
      "args": ["-y", "@geosynk/12dsynergy-mcp"],
      "env": {
        "SYNERGY_URL": "https://your-server.12dsynergycloud.com",
        "SYNERGY_TOKEN": "your-personal-access-token"
      }
    }
  }
}
```

| Client | Where the configuration lives |
|---|---|
| Claude Desktop | Settings > Developer > Edit Config (`claude_desktop_config.json`) |
| Cursor | `~/.cursor/mcp.json`, or `.cursor/mcp.json` in a project |
| VS Code | `.vscode/mcp.json`, with `"servers"` in place of `"mcpServers"` |
| Others | Any client that runs a local (stdio) MCP server: command `npx`, arguments `-y @geosynk/12dsynergy-mcp` |

### Check it works

Ask the AI client to "check the 12d Synergy connection". It should answer with your server's version. If the server
does not connect, the usual causes are a wrong `SYNERGY_URL` (use the root address, with nothing after the host name)
or an expired token.

### Allowing changes

The server is read-only until you add `"SYNERGY_ALLOW_MODIFY": "true"` to the `env` block and restart the client. See
[Safety](#-safety) before you do.

### Updating

`npx` keeps the version it first downloaded. To move to the newest release, use `@geosynk/12dsynergy-mcp@latest` as
the package name in the arguments, then restart the client. To stay on one version, name it:
`@geosynk/12dsynergy-mcp@0.1.1`.

### Getting a token

1. An administrator enables "Creation and Authentication of Personal Access Tokens" under Administration > System
   Settings > Web.
2. In the 12d Synergy web client, open your profile, choose Personal Access Tokens and create one. The token is shown
   once, so copy it then.

The token acts as you: the server can see and do what your account can. Tokens expire after the number of days set at
creation.

## ⚙️ Configuration

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `SYNERGY_URL` | yes | none | Root address of your 12d Synergy server |
| `SYNERGY_TOKEN` | yes | none | Personal access token |
| `SYNERGY_ALLOW_MODIFY` | no | `false` | Set to `true` to add the modify tools |
| `SYNERGY_DOWNLOAD_DIR` | no | `~/12dsynergy-downloads` | Where downloaded files are saved |
| `SYNERGY_UPLOAD_DIR` | no | none | With the modify tools on: only files inside this folder can be uploaded |
| `SYNERGY_ALLOW_HTTP` | no | `false` | Set to `true` to allow an `http://` server address, which sends the token unencrypted |

On start the server checks the URL, the token and the server version, and stops with a clear message if any is wrong.

---

## 🧰 Tools

### Read-only

| Tool | What it does |
|---|---|
| `synergy_server_info` | Confirms the connection and returns the server version |
| `synergy_search_jobs` | Finds jobs by name, quick term or attributes |
| `synergy_list_job_items` | Lists a job's sub-jobs and top-level folders |
| `synergy_list_folder` | Lists a folder's sub-folders and files |
| `synergy_get_file` | Returns a file's details, latest version and the attributes set on it |
| `synergy_list_file_search_attributes` | Lists the attributes file search accepts, with the allowed values of choice attributes |
| `synergy_search_files` | Searches files in a job or folder by name, content and attribute filters |
| `synergy_download_file` | Saves a file version to the download folder and returns the path |
| `synergy_list_tasks` | Lists or searches the tasks of a job |
| `synergy_get_job` | Returns a job's details and attributes |
| `synergy_get_file_history` | Lists the changes made to a file: version, kind of change, who, when, description |
| `synergy_list_changed_files` | Lists the files changed since a date in a job or folder |
| `synergy_search_contacts` / `synergy_get_contact` | Finds contacts; returns one with its companies and attributes |
| `synergy_list_issued_file_sets` | Lists a job's issued file sets by type |
| `synergy_get_issued_file_set` | Describes a set, the files of a set version, or one issue with its recipients |
| `synergy_download_issue` | Saves an issue's files as a zip, or its transmittal, to the download folder |

Lists return 25 items per page (100 at most) with the total count, so a large job does not flood the conversation.

Two tools can be slow on a large job, because of how the server answers:

- `synergy_search_files` can take up to a minute across a whole job. A file name or a folder scope makes it faster.
- `synergy_list_tasks` can take up to a minute on first use for a job with many tasks; the server sends every task at
  once. The result is kept for five minutes, so further calls are immediate.

Every route used is in the API reference that each 12d Synergy server publishes at `/api-docs/ui/index`. Some of
them, file search among them, are not described on the 12d Synergy help website.

### Modify (only with `SYNERGY_ALLOW_MODIFY=true`)

| Tool | What it does |
|---|---|
| `synergy_upload_file` | Uploads a file from your machine into a folder; can add a new version when the name exists |
| `synergy_create_folder` | Creates a folder in a folder, or at the top level of a job |
| `synergy_create_task` | Creates a task of a named task type |
| `synergy_checkout_file` / `synergy_checkin_file` / `synergy_cancel_checkout` | Check-out workflow |
| `synergy_delete_file` / `synergy_restore_file` | Marks a file as deleted, or restores a deleted one |
| `synergy_delete_task` | Deletes a task; there is no restore tool for tasks |
| `synergy_move_file` / `synergy_copy_file` / `synergy_rename_file` | Moves, copies or renames a file; refused when the name is taken |
| `synergy_create_job` | Creates a job or sub-job, with job attribute values; there is no tool that deletes a job |

Uploading a name that already exists in the folder is refused unless you ask for a new version. Uploads are limited to
200 MB per file, and every upload, check-in, delete and restore needs a change description,
which 12d Synergy records in the file's history. With the flag on, the AI client can upload any file your account can
read on your machine. Set `SYNERGY_UPLOAD_DIR` to a folder to limit uploads to files inside it; this is recommended,
because text coming from the server (a file name, a task description) could try to talk the AI client into uploading
something else.

## 🔒 Safety

- With the flag off, the modify tools are not registered, so the AI client cannot see or call them.
- Permanent removal of a file (purge) is never available, with or without the flag. A deleted file can be restored.
- Deleting a task and creating a job have no undo here; their descriptions tell the AI client to confirm with you first.
- Issuing a file set, which emails files to contacts, is not available, and neither is editing contacts or companies.
- The token is never written to logs, tool results or error messages, and an `http://` address is refused unless you
  allow it, so the token is not sent unencrypted by mistake.
- With `SYNERGY_UPLOAD_DIR` set, a file outside that folder cannot be uploaded, even through a link placed inside it.
- Downloads are saved only inside the download folder, whatever the file is named on the server.

## 🗺️ Roadmap

| Phase | Scope | State |
|---|---|---|
| 1 | Read-only tools: jobs, folders, files, file search, download, tasks | released |
| 2 | Modify tools behind the flag: upload, folders, tasks, check-out, delete and restore | released |
| 3 | Job details, file history, changed files, contacts, issued file sets; move, copy, rename, create a job | released |

---

## 🛠️ Developing

| Script | What it does |
|---|---|
| `pnpm build` | Builds the server to `dist/` |
| `pnpm typecheck` / `pnpm lint` | Types; ESLint |
| `pnpm test` | Unit tests (Vitest) on recorded responses |
| `pnpm live-check` | Read-only check against a real server, using `SYNERGY_URL` and `SYNERGY_TOKEN` from `.env` |
| `pnpm live-modify-check <folder-id>` | **Writes to the server**, only inside the scratch folder you name; `--tasks <job-id> <task-type>` also creates and deletes one task |

`.env` is git-ignored; never commit a token. Run `pnpm build` before `pnpm live-check`, which starts the built server
the way an MCP client would and calls every read tool once. Pass a job ID to choose the job: `pnpm live-check 100_1`.

### Releasing

Publish a GitHub release with a tag such as `v0.1.1`. CI runs the checks, sets the package version from the tag and
publishes to npm. A pre-release tag such as `v0.2.0-beta.1` goes to the `next` channel.

## License

[MIT](LICENSE) © Geosynk

## Learn more

- [12d Synergy REST API documentation](https://help.12dsynergy.com/docs/restapi)
- [Model Context Protocol](https://modelcontextprotocol.io/)

---

## About Geosynk

[Geosynk](https://geosynk.com.au/) is an Australian geospatial engineering and software consultancy delivering
enterprise GIS architecture, custom VertiGIS solutions and modern web applications.

- **Website:** [geosynk.com.au](https://geosynk.com.au/)
- **Issues and feature requests:** [github.com/geosynk-lab/12dsynergy-mcp/issues](https://github.com/geosynk-lab/12dsynergy-mcp/issues)
