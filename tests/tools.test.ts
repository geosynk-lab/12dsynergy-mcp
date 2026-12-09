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
  JobID: id("93_1"),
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
  it("registers only read-only tools", async () => {
    const { client } = await connectTestClient({});
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "synergy_list_folder",
      "synergy_list_job_items",
      "synergy_search_jobs",
      "synergy_server_info",
    ]);
    expect(tools.every((tool) => tool.annotations?.readOnlyHint === true)).toBe(true);
  });
});

describe("synergy_server_info", () => {
  it("returns the version and whether modify tools are on", async () => {
    const { call } = await connectTestClient({ "GET /api/server/getVersion": { json: "5.1.7.956" } });
    const result = await call("synergy_server_info");
    expect(result.data).toEqual({ url: "https://synergy.example.com", version: "5.1.7.956", modify_tools_enabled: false });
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
      "GET /api/v1/jobs/93_1/items": { json: { SubJobs: [job("94_1", "Child")], SubFolders: [folder("500_1", "01 Design")] } },
    });
    const result = await call("synergy_list_job_items", { job_id: "93_1" });
    expect(result.data.sub_jobs).toHaveLength(1);
    expect(result.data.folders).toEqual([{ id: "500_1", name: "01 Design", sub_folders: 2, updated: "2026-02-02T00:00:00" }]);
  });
});

describe("synergy_list_folder", () => {
  const routes = {
    "GET /api/v1/folders/500_1/items": {
      json: { FolderID: id("500_1"), ParentFolderID: null, JobID: id("93_1"), SubFolders: [folder("501_1", "Sub")] },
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
    expect(result.data.job_id).toBe("93_1");
    expect(result.data.sub_folders).toHaveLength(1);
    expect(result.data.files.items[0]).toMatchObject({ id: "900_1", name: "notes.txt", latest_version: 2, size: "1.13 KB" });
  });

  it("escapes IDs so they cannot change the request path", async () => {
    const { call, calls } = await connectTestClient(routes);
    await call("synergy_list_folder", { folder_id: "../../admin" });
    expect(calls.every((c) => c.url.pathname.startsWith("/api/v1/folders/..%2F..%2Fadmin/"))).toBe(true);
  });
});
