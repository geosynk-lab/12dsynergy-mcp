import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { connectTestClient, id, page } from "./helpers.js";

const job = (idString: string, name: string) => ({
  ID: id(idString),
  Name: name,
  Description: "",
  Path: name,
  Type: "Project",
  CreatedDate: "2026-01-01T00:00:00",
  JobCreatorName: "Someone",
  ParentJobID: null,
  NoOfChildren: 0,
  NoOfFolders: 3,
  EntityObject: { large: "payload the model should never see" },
});

const folder = (idString: string, name: string) => ({
  ID: id(idString),
  Name: name,
  ParentFolderID: null,
  JobID: id("100_1"),
  NoOfSubFolders: 2,
  UpdatedOn: "2026-02-02T00:00:00",
});

const file = (idString: string, name: string) => ({
  ID: id(idString),
  FileName: name,
  FolderID: id("500_1"),
  Path: `Job/Folder/${name}`,
  State: "Normal",
  LatestVersion: 2,
  Size: 1157,
  SizeReadable: "1.13 KB",
  FileType: "Text Document",
  IsCheckedOut: false,
  LastChangedBy: "Someone",
  LastChangedTime: "2026-03-03T00:00:00",
});

describe("tool registration", () => {
  it("registers only tools that cannot change the 12d Synergy server", async () => {
    const { client } = await connectTestClient({});
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "synergy_download_file",
      "synergy_download_issue",
      "synergy_get_contact",
      "synergy_get_file",
      "synergy_get_file_history",
      "synergy_get_issued_file_set",
      "synergy_get_job",
      "synergy_list_changed_files",
      "synergy_list_file_search_attributes",
      "synergy_list_folder",
      "synergy_list_issued_file_sets",
      "synergy_list_job_items",
      "synergy_list_tasks",
      "synergy_search_contacts",
      "synergy_search_files",
      "synergy_search_jobs",
      "synergy_server_info",
    ]);
    // The download tools write a local file, so they are the ones not marked read-only; nothing is destructive.
    const notReadOnly = tools.filter((tool) => tool.annotations?.readOnlyHint !== true);
    expect(notReadOnly.map((tool) => tool.name).sort()).toEqual(["synergy_download_file", "synergy_download_issue"]);
    expect(notReadOnly.every((tool) => tool.annotations?.destructiveHint === false)).toBe(true);
  });
});

describe("synergy_server_info", () => {
  it("returns the version and whether modify tools are on", async () => {
    const { call } = await connectTestClient({ "GET /api/server/getVersion": { json: "5.1.7.956" } });
    const result = await call("synergy_server_info");
    expect(result.data).toEqual({
      url: "https://synergy.example.com",
      version: "5.1.7.956",
      modify_tools_enabled: false,
    });
  });
});

describe("synergy_search_jobs", () => {
  it("sends every field the server requires and returns compact jobs with paging", async () => {
    const { call, calls } = await connectTestClient({
      "POST /api/v1/jobs/search": { json: page([job("51_1", "Alpha"), job("52_1", "Beta")], 184, 1, 2) },
    });
    const result = await call("synergy_search_jobs", { name: "a", page_size: 2 });
    expect(calls[0]?.body).toEqual({ QuickSearchTerm: "", Name: "a", Page: 1, PageSize: 2, Attributes: [] });
    expect(result.data).toMatchObject({ page: 1, total_pages: 92, total_items: 184, next_page: 2 });
    expect(result.data.items[0]).toEqual({
      id: "51_1",
      name: "Alpha",
      path: "Alpha",
      type: "Project",
      sub_jobs: 0,
      folders: 3,
    });
  });

  it("rejects a page size above the cap", async () => {
    const { call } = await connectTestClient({});
    const result = await call("synergy_search_jobs", { page_size: 5000 });
    expect(result.isError).toBe(true);
  });

  it("returns a tool error, not a crash, when the server fails", async () => {
    const { call } = await connectTestClient({ "POST /api/v1/jobs/search": { status: 403, json: {} } });
    const result = await call("synergy_search_jobs", {});
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/does not have permission/);
  });
});

describe("synergy_list_job_items", () => {
  it("lists sub-jobs and folders", async () => {
    const { call } = await connectTestClient({
      "GET /api/v1/jobs/100_1/items": {
        json: { SubJobs: [job("94_1", "Child")], SubFolders: [folder("500_1", "01 Design")] },
      },
    });
    const result = await call("synergy_list_job_items", { job_id: "100_1" });
    expect(result.data.sub_jobs).toHaveLength(1);
    expect(result.data.folders).toEqual([
      { id: "500_1", name: "01 Design", sub_folders: 2, updated: "2026-02-02T00:00:00" },
    ]);
  });
});

describe("synergy_list_folder", () => {
  const routes = {
    "GET /api/v1/folders/500_1/items": {
      json: { FolderID: id("500_1"), ParentFolderID: null, JobID: id("100_1"), SubFolders: [folder("501_1", "Sub")] },
    },
    "GET /api/v1/folders/500_1/files": { json: page([file("900_1", "notes.txt")]) },
  };

  it("returns sub-folders and a page of files, hiding deleted files by default", async () => {
    const { call, calls } = await connectTestClient(routes);
    const result = await call("synergy_list_folder", { folder_id: "500_1", filter: "notes" });
    const filesCall = calls.find((c) => c.url.pathname.endsWith("/files"));
    expect(filesCall?.url.searchParams.get("show_deleted_files")).toBe("false");
    expect(filesCall?.url.searchParams.get("filter")).toBe("notes");
    expect(filesCall?.url.searchParams.get("page_size")).toBe("25");
    expect(result.data.job_id).toBe("100_1");
    expect(result.data.sub_folders).toHaveLength(1);
    expect(result.data.files.items[0]).toMatchObject({
      id: "900_1",
      name: "notes.txt",
      latest_version: 2,
      size: "1.13 KB",
    });
  });

  it("escapes IDs so they cannot change the request path", async () => {
    const { call, calls } = await connectTestClient(routes);
    await call("synergy_list_folder", { folder_id: "../../admin" });
    expect(calls.every((c) => c.url.pathname.startsWith("/api/v1/folders/..%2F..%2Fadmin/"))).toBe(true);
  });
});

describe("synergy_download_file", () => {
  it("saves the latest version inside the download folder and returns the path", async () => {
    const downloadDir = await mkdtemp(path.join(os.tmpdir(), "synergy-test-"));
    try {
      const { call, calls } = await connectTestClient(
        {
          "GET /api/v1/files/900_1": { json: file("900_1", "../../escape.txt") },
          "POST /api/v1/files/900_1/download": { text: "file bytes" },
        },
        { downloadDir },
      );
      const result = await call("synergy_download_file", { file_id: "900_1" });
      expect(result.data.saved_to).toBe(path.join(downloadDir, "900_1_v2", "escape.txt"));
      expect(await readFile(result.data.saved_to, "utf8")).toBe("file bytes");
      expect(calls.find((c) => c.method === "POST")?.url.searchParams.get("version")).toBe("2");
    } finally {
      await rm(downloadDir, { recursive: true, force: true });
    }
  });
});

const searchAttribute = (name: string, internalName: string) => ({
  Name: name,
  Context: "File",
  Value: null,
  Operation: 0,
  OperationName: "=",
  SearchQueryType: 8,
  Attribute: {
    Name: internalName,
    DisplayName: name,
    AttributeTypeName: "System.Int32",
    IsEnum: false,
    IsTrueFalse: false,
    EnumItems: [],
  },
});

describe("synergy_search_files", () => {
  const routes = {
    "GET /api/v1/attributes/getStandardFileSearchAttributes": { json: [searchAttribute("Version", "version")] },
    "GET /api/v1/files/SearchAttributes": { json: [] },
    "POST /api/v1/files/search": { json: page([file("900_1", "plan.pdf")], 40) },
  };

  it("sends a bare extension with a wildcard in front, since the server finds nothing for a leading dot", async () => {
    const { call, calls } = await connectTestClient(routes);
    const sent = async (file_name: string) => {
      calls.length = 0;
      await call("synergy_search_files", { job_id: "100_1", file_name });
      return (calls.find((c) => c.url.pathname === "/api/v1/files/search")?.body as { FileName: string }).FileName;
    };
    expect(await sent(".pdf")).toBe("*.pdf");
    expect(await sent("plan.pdf")).toBe("plan.pdf");
    expect(await sent("*.pdf")).toBe("*.pdf");
  });

  it("sends the scope, name and resolved attribute filters", async () => {
    const { call, calls } = await connectTestClient(routes);
    const result = await call("synergy_search_files", {
      job_id: "100_1",
      file_name: "plan",
      filters: [{ attribute: "version", operator: ">", value: 1 }],
    });
    const body = calls.find((c) => c.url.pathname === "/api/v1/files/search")?.body as Record<string, unknown>;
    expect(body).toMatchObject({
      Page: 1,
      PageSize: 25,
      FileName: "plan",
      Contents: "",
      LimitSearchTo: 2,
      LimitID: { _id: 100, _server_id: 1, IDString: "100_1" },
      ShowDeletedFiles: false,
    });
    expect(body["Attributes"]).toEqual([
      { ...searchAttribute("Version", "version"), Value: 1, Operation: 3, OperationName: ">" },
    ]);
    expect(result.data).toMatchObject({ total_items: 40, next_page: 2 });
    expect(result.data.items[0].name).toBe("plan.pdf");
  });

  it("limits a folder search to that folder when sub-levels are off", async () => {
    const { call, calls } = await connectTestClient(routes);
    await call("synergy_search_files", { folder_id: "500_1", include_sub_levels: false });
    expect(calls[0]?.body).toMatchObject({ LimitSearchTo: 3, LimitID: { IDString: "500_1" }, Attributes: [] });
  });

  it("needs exactly one scope", async () => {
    const { call, calls } = await connectTestClient(routes);
    expect((await call("synergy_search_files", {})).text).toMatch(/exactly one of job_id or folder_id/);
    expect((await call("synergy_search_files", { job_id: "100_1", folder_id: "500_1" })).isError).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it("explains an unknown attribute and a malformed ID without searching", async () => {
    const { call, calls } = await connectTestClient(routes);
    const unknown = await call("synergy_search_files", {
      job_id: "100_1",
      filters: [{ attribute: "Colour", value: "red" }],
    });
    expect(unknown.text).toMatch(/No searchable attribute is named "Colour"/);
    const badId = await call("synergy_search_files", { job_id: "ninety-three" });
    expect(badId.text).toMatch(/not a valid 12d Synergy ID/);
    expect(calls.some((c) => c.url.pathname === "/api/v1/files/search")).toBe(false);
  });
});

const choiceAttribute = () => ({
  ...searchAttribute("Discipline", "discipline"),
  Context: "File",
  Attribute: {
    Name: "discipline",
    DisplayName: "Discipline",
    AttributeTypeName: "Contracts.Data.AttributeEnumItem",
    IsEnum: true,
    IsTrueFalse: false,
    EnumItems: [],
    Info: {
      enum_items: [
        { value: "CIV", display_name: "Civil", id: id("11_1") },
        { value: "STR", display_name: "Structural", id: id("12_1") },
      ],
    },
  },
});

describe("custom attributes", () => {
  const routes = {
    "GET /api/v1/attributes/getStandardFileSearchAttributes": { json: [searchAttribute("Version", "version")] },
    "GET /api/v1/files/SearchAttributes": { json: [choiceAttribute()] },
    "POST /api/v1/files/search": { json: page([file("900_1", "plan.pdf")]) },
  };

  it("lists standard attributes, and looks up custom ones only when a name is given", async () => {
    const { call, calls } = await connectTestClient(routes);
    const plain = await call("synergy_list_file_search_attributes");
    expect(plain.data).toEqual({ standard: [{ name: "Version", kind: "File", type: "Int32" }], custom: [] });
    expect(calls).toHaveLength(1);

    const named = await call("synergy_list_file_search_attributes", { name: "disc" });
    expect(named.data.custom[0]).toEqual({
      name: "Discipline",
      kind: "File",
      type: "choice",
      values: ["Civil", "Structural"],
    });
    // The server wants numeric contexts: 8 for file attributes, 16 for file change attributes.
    const contexts = calls
      .filter((c) => c.url.pathname === "/api/v1/files/SearchAttributes")
      .map((c) => c.url.searchParams.get("context"));
    expect(contexts.sort()).toEqual(["16", "8"]);
  });

  it("sends a choice filter as the choice record, matched by its text", async () => {
    const { call, calls } = await connectTestClient(routes);
    await call("synergy_search_files", { job_id: "100_1", filters: [{ attribute: "discipline", value: "civil" }] });
    const body = calls.find((c) => c.url.pathname === "/api/v1/files/search")?.body as {
      Attributes: { Value: unknown }[];
    };
    expect(body.Attributes[0]?.Value).toEqual({ value: "CIV", display_name: "Civil", id: id("11_1") });
  });

  it("names the allowed values when a choice does not exist", async () => {
    const { call, calls } = await connectTestClient(routes);
    const result = await call("synergy_search_files", {
      job_id: "100_1",
      filters: [{ attribute: "Discipline", value: "Marine" }],
    });
    expect(result.text).toBe(
      '"Marine" is not a value of the attribute "Discipline". Allowed values: Civil, Structural.',
    );
    expect(calls.some((c) => c.url.pathname === "/api/v1/files/search")).toBe(false);
  });
});

describe("synergy_get_file", () => {
  it("returns the attributes set on the file as plain name and value pairs", async () => {
    const { call } = await connectTestClient({
      "GET /api/v1/files/900_1": {
        json: {
          ...file("900_1", "plan.pdf"),
          Attributes: [
            {
              name: "discipline",
              display_name: "Discipline",
              value: { _value: "Civil", enum_id: id("1_1"), value_id: null },
            },
            { name: "sheets", display_name: null, value: { _value: 4, enum_id: null, value_id: null } },
          ],
          ChangeAttributes: null,
        },
      },
    });
    const result = await call("synergy_get_file", { file_id: "900_1" });
    expect(result.data.attributes).toEqual([
      { name: "Discipline", value: "Civil" },
      { name: "sheets", value: 4 },
    ]);
    expect(result.data.change_attributes).toEqual([]);
  });
});

const task = (idString: string, name: string, closed: boolean, children: unknown[] = []) => ({
  id: id(idString),
  parent_item_id: null,
  name,
  description: "",
  progress: closed ? 100 : 10,
  priority: 1,
  task_state_name: closed ? "Closed" : "Open",
  is_closed: closed,
  due_date_utc: "2026-06-01T00:00:00",
  start_date_utc: null,
  task_path: name,
  task_type: { name: "RFI" },
  AssignedContacts: [{ first_name: "Sam", last_name: "Lee", email: "should-not-appear@example.com" }],
  children,
});

describe("synergy_list_tasks", () => {
  const routes = {
    "GET /api/v1/tasks/getTaskList": {
      json: [task("1_1", "Parent", false, [task("2_1", "Open child", false), task("3_1", "Closed child", true)])],
    },
  };

  it("flattens the task tree and hides closed tasks by default", async () => {
    const { call } = await connectTestClient(routes);
    const result = await call("synergy_list_tasks", { job_id: "100_1" });
    expect(result.data.total_items).toBe(2);
    expect(result.data.items[1]).toMatchObject({
      id: "2_1",
      parent_task_id: "1_1",
      state: "Open",
      assigned_to: ["Sam Lee"],
    });
    expect(result.text).not.toContain("should-not-appear");
  });

  it("filters by name, pages locally and fetches the job's tasks only once", async () => {
    const { call, calls } = await connectTestClient(routes);
    const all = await call("synergy_list_tasks", { job_id: "100_1", include_closed: true, page_size: 2 });
    expect(all.data).toMatchObject({ total_items: 3, total_pages: 2, next_page: 2 });
    const named = await call("synergy_list_tasks", { job_id: "100_1", include_closed: true, name: "closed" });
    expect(named.data.items.map((t: { id: string }) => t.id)).toEqual(["3_1"]);
    expect(calls).toHaveLength(1);
  });
});
