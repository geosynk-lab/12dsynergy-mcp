<p align="center">
  <a href="https://geosynk.com.au/" target="_blank" rel="noopener noreferrer">
    <img src="https://geosynk.com.au/images/logo/LOGO_MAIN1.svg" alt="Geosynk" width="380" />
  </a>
</p>

# @geosynk/12dsynergy-mcp

[![Status: in development](https://img.shields.io/badge/status-in%20development-orange.svg)](implementation_plan.md)
[![Maintained by Geosynk](https://img.shields.io/badge/maintained%20by-Geosynk-f47c22.svg)](https://geosynk.com.au/)
[![12d Synergy REST API](https://img.shields.io/badge/12d%20Synergy-REST%20API-0078d4.svg)](https://help.12dsynergy.com/docs/restapi)

An MCP server for [12d Synergy](https://www.12dsynergy.com/). Give it your server URL and a personal access token, and
an AI client (Claude, Cursor, Copilot and others) can browse jobs and folders, search files, download them and read
tasks. Anything that changes data is off until you turn it on.

> **Status:** phase 1 (the read-only tools) is built and checked against a 12d Synergy 5.1 server. The package is not
> yet published to npm, and the modify tools (phase 2) are not built. See [implementation_plan.md](implementation_plan.md)
> and [walkthrough.md](walkthrough.md).

- **Read-only by default:** modify tools do not exist for the AI client unless you set one flag.
- **Runs on your machine:** the token stays in your own MCP client configuration.
- **Not an official 12d product:** built and maintained by Geosynk on the 12d Synergy REST API.

---

## 🚀 Install

Add the server to your MCP client configuration:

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

Requirements: Node 20 or later, and a 12d Synergy server on version 5 or later.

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

On start the server checks the URL, the token and the server version, and stops with a clear message if any is wrong.

---

## 🧰 Tools

### Read-only (phase 1)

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

Lists return 25 items per page (100 at most) with the total count, so a large job does not flood the conversation.

Two tools can be slow on a large job, because of how the server answers:

- `synergy_search_files` can take up to a minute across a whole job. A file name or a folder scope makes it faster.
- `synergy_list_tasks` can take up to a minute on first use for a job with many tasks; the server sends every task at
  once. The result is kept for five minutes, so further calls are immediate.

Every route used is in the API reference that each 12d Synergy server publishes at `/api-docs/ui/index`. Some of
them, file search among them, are not described on the 12d Synergy help website.

### Modify (phase 2, only with `SYNERGY_ALLOW_MODIFY=true`)

| Tool | What it does |
|---|---|
| `synergy_upload_file` | Uploads a new file or a new version |
| `synergy_create_folder` | Creates a folder |
| `synergy_create_task` | Creates a task |
| `synergy_checkout_file` / `synergy_checkin_file` / `synergy_cancel_checkout` | Check-out workflow |
| `synergy_delete_file` / `synergy_restore_file` | Deletes a file, or restores a deleted one |
| `synergy_delete_task` | Deletes a task |

## 🔒 Safety

- With the flag off, the modify tools are not registered, so the AI client cannot see or call them.
- Permanent removal (purge) is never available, with or without the flag. A deleted file can be restored.
- The token is never written to logs, tool results or error messages.
- Downloads are saved only inside the download folder, whatever the file is named on the server.

## 🗺️ Roadmap

| Phase | Scope | State |
|---|---|---|
| 1 | Read-only tools: jobs, folders, files, file search, download, tasks | built, not released |
| 2 | Modify tools behind the flag: upload, folders, tasks, check-out, delete and restore | planned |
| 3 | Transmittals, issues, contacts, create a job, move and copy files, file history | later |

---

## 🛠️ Developing

| Script | What it does |
|---|---|
| `pnpm build` | Builds the server to `dist/` |
| `pnpm typecheck` / `pnpm lint` | Types; ESLint |
| `pnpm test` | Unit tests (Vitest) on recorded responses |
| `pnpm live-check` | Read-only check against a real server, using `SYNERGY_URL` and `SYNERGY_TOKEN` from `.env` |

`.env` is git-ignored; never commit a token. Run `pnpm build` before `pnpm live-check`, which starts the built server
the way an MCP client would and calls every read tool once. Pass a job ID to choose the job: `pnpm live-check 93_1`.

## Learn more

- [12d Synergy REST API documentation](https://help.12dsynergy.com/docs/restapi)
- [Model Context Protocol](https://modelcontextprotocol.io/)

---

## About Geosynk

[Geosynk](https://geosynk.com.au/) is an Australian geospatial engineering and software consultancy delivering
enterprise GIS architecture, custom VertiGIS solutions and modern web applications.

- **Website:** [geosynk.com.au](https://geosynk.com.au/)
- **Issues and feature requests:** [github.com/geosynk-lab/12dsynergy-mcp/issues](https://github.com/geosynk-lab/12dsynergy-mcp/issues)
