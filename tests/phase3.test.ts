import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connectTestClient, id, page, TEST_SERVER_GUID } from "./helpers.js";

const on = { allowModify: true };
const fileRecord = {
  ID: id("900_1"),
  FileName: "plan.pdf",
  FolderID: id("500_1"),
  LatestVersion: 2,
  Size: 10,
  IsCheckedOut: false,
};
const contact = {
  id: id("40_1"),
  first_name: "Ada",
  last_name: "Lee",
  email: "ada@example.com",
  is_user: true,
  active: true,
};

let downloadDir = "";
beforeAll(async () => {
  downloadDir = await mkdtemp(path.join(os.tmpdir(), "synergy-phase3-"));
});
afterAll(() => rm(downloadDir, { recursive: true, force: true }));

describe("synergy_get_job", () => {
  it("returns the job with its attributes as plain values", async () => {
    const job = {
      ID: id("100_1"),
      Name: "Bridge",
      Description: "",
      NoOfChildren: 0,
      NoOfFolders: 3,
      JobCreatorName: "Ada Lee",
      CreatedDate: "2026-01-01T00:00:00",
      Attributes: [
        { name: "stage", display_name: "Stage", value: { _value: "Design" } },
        { name: "empty", display_name: null, value: null },
      ],
    };
    const { call, calls } = await connectTestClient({ "GET /api/v1/jobs/100_1": { json: job } });
    const result = await call("synergy_get_job", { job_id: "100_1" });
    expect(calls[0]?.url.searchParams.get("retrieve_attributes")).toBe("true");
    expect(result.data).toMatchObject({
      id: "100_1",
      created_by: "Ada Lee",
      attributes: [
        { name: "Stage", value: "Design" },
        { name: "empty", value: null },
      ],
    });
  });
});

describe("file history and changed files", () => {
  it("lists a file's changes with the change type as a word", async () => {
    const history = {
      PageNumber: 1,
      PageSize: 25,
      TotalRows: 2,
      TotalPages: 1,
      History: [
        {
          version: 2,
          change_by: "Ada Lee",
          utc_change_time: "2026-03-02T00:00:00",
          change_type: 5,
          file_change_data: { description: "Rev B" },
        },
        {
          version: 1,
          change_by: "Ada Lee",
          utc_change_time: "2026-03-01T00:00:00",
          change_type: 1,
          file_change_data: null,
        },
      ],
    };
    const { call } = await connectTestClient({ "GET /api/v1/files/900_1/history": { json: history } });
    const result = await call("synergy_get_file_history", { file_id: "900_1" });
    expect(result.data).toMatchObject({
      total_items: 2,
      items: [
        { version: 2, change: "renamed", by: "Ada Lee", description: "Rev B" },
        { version: 1, change: "added" },
      ],
    });
  });

  it("asks for changed files with the query in the body of a GET", async () => {
    const changed = page([
      {
        Id: id("900_1"),
        Name: "plan.pdf",
        ChangeTime: "2026-03-02T00:00:00",
        ChangeType: 3,
        ParentFolderId: id("500_1"),
        ParentJobId: id("100_1"),
      },
    ]);
    const { call, calls } = await connectTestClient({ "GET /api/v1/files/getChangedFiles": { json: changed } });
    const result = await call("synergy_list_changed_files", { folder_id: "500_1", since: "2026-03-01", page_size: 10 });
    expect(calls[0]?.method).toBe("GET");
    expect(calls[0]?.body).toEqual({
      StartDateTime: "2026-03-01T00:00:00.000Z",
      IsRecursive: true,
      JobId: null,
      FolderId: { _id: 500, _server_id: 1, IDString: "500_1" },
      Page: 1,
      PageSize: 10,
    });
    expect(result.data.items).toEqual([
      {
        id: "900_1",
        name: "plan.pdf",
        change: "deleted",
        changed: "2026-03-02T00:00:00",
        folder_id: "500_1",
        job_id: "100_1",
      },
    ]);
  });

  it("needs exactly one scope and a real date", async () => {
    const { call, calls } = await connectTestClient({});
    expect((await call("synergy_list_changed_files", { since: "2026-03-01" })).text).toMatch(/job_id or folder_id/);
    expect(
      (await call("synergy_list_changed_files", { job_id: "100_1", folder_id: "500_1", since: "2026-03-01" })).text,
    ).toMatch(/one of the two/);
    expect((await call("synergy_list_changed_files", { job_id: "100_1", since: "last week" })).text).toMatch(
      /not a date/,
    );
    expect(calls).toHaveLength(0);
  });
});

describe("contacts", () => {
  it("pages the whole reply of a contact search locally", async () => {
    const everyone = Array.from({ length: 30 }, (_, index) => ({ ...contact, id: id(`${index + 1}_1`) }));
    const { call, calls } = await connectTestClient({ "GET /api/v1/Contacts/simpleSearch": { json: everyone } });
    const result = await call("synergy_search_contacts", { text: "ada", users_only: true, page: 2, page_size: 25 });
    expect(calls[0]?.url.searchParams.get("term")).toBe("ada");
    expect(calls[0]?.url.searchParams.get("users_only")).toBe("true");
    expect(result.data).toMatchObject({ total_items: 30, page: 2, next_page: null });
    expect(result.data.items).toHaveLength(5);
    expect(result.data.items[0]).toEqual({
      id: "26_1",
      name: "Ada Lee",
      email: "ada@example.com",
      is_user: true,
      active: true,
    });
  });

  it("returns a contact with companies and attributes", async () => {
    const details = {
      ...contact,
      companies: [{ id: id("4_1"), name: "Acme" }],
      attributes: [{ name: "role", display_name: "Role", value: { _value: "Surveyor" } }],
    };
    const { call } = await connectTestClient({ "GET /api/v1/Contacts/40_1": { json: details } });
    expect((await call("synergy_get_contact", { contact_id: "40_1" })).data).toMatchObject({
      name: "Ada Lee",
      companies: [{ id: "4_1", name: "Acme" }],
      attributes: [{ name: "Role", value: "Surveyor" }],
    });
  });
});

describe("issued file sets", () => {
  const set = {
    id: id("60_1"),
    name: "IFC drawings",
    description: "",
    set_version: 2,
    has_issues: true,
    created_date_utc: "2026-02-01T00:00:00",
    created_by: contact,
    versions: [
      {
        version: 1,
        files: [{ file_id: id("900_1"), file_name: "plan.pdf", version: 2 }],
        issues: [
          {
            id: id("70_1"),
            issue_date: "2026-02-02T00:00:00",
            issued_by: contact,
            issued_to: [{}, {}],
            additional_note: "For construction",
            transmittal_file_name: "T-001.pdf",
            set_version: 1,
          },
        ],
      },
    ],
  };
  const issue = {
    IssueID: id("70_1"),
    IssueSetID: id("60_1"),
    Files: [{ file_id: id("900_1"), file_name: "plan.pdf", version: 2 }],
    Notes: "For construction",
    To: [{ contact }],
    Cc: [],
    HasTransmittalFile: true,
    TransmittalFileName: "T-001.pdf",
  };
  const routes = {
    "GET /api/v1/issued-files/getJobFileSetTypes": {
      json: [
        { type_id: id("7_1"), type_name: "Transmittal", description: "", num_file_sets: 1 },
        { type_id: id("8_1"), type_name: "Unused", description: "", num_file_sets: 0 },
      ],
    },
    "GET /api/v1/issued-files/getIssuedFileSets": { json: [set] },
    "GET /api/v1/issued-files/getIssuedFileSet/60_1/true": { json: set },
    "GET /api/v1/issued-files/getIssuedFileSetVersionFiles/60_1/1": { json: set.versions[0]?.files },
    "GET /api/v1/issued-files/getIssueDetails/70_1": { json: issue },
    "GET /api/v1/issued-files/downloadIssuedFiles/70_1/60_1/true": { text: "zip bytes" },
    "GET /api/v1/issued-files/downloadTransmittalFile/70_1/60_1/T-001.pdf": { text: "transmittal bytes" },
  };

  it("lists a job's sets by type, asking only for types that have sets", async () => {
    const { call, calls } = await connectTestClient(routes);
    const result = await call("synergy_list_issued_file_sets", { job_id: "100_1" });
    expect(result.data).toMatchObject({
      total_sets: 1,
      types: [
        { type: "Transmittal", sets: [{ id: "60_1", name: "IFC drawings", latest_version: 2, created_by: "Ada Lee" }] },
        { type: "Unused", sets: [] },
      ],
    });
    expect(calls.filter((c) => c.url.pathname.endsWith("getIssuedFileSets"))).toHaveLength(1);
  });

  it("describes a set, a set version and an issue", async () => {
    const { call } = await connectTestClient(routes);
    expect((await call("synergy_get_issued_file_set", { set_id: "60_1" })).data.versions).toEqual([
      {
        version: 1,
        files: 1,
        issues: [
          {
            id: "70_1",
            issued: "2026-02-02T00:00:00",
            issued_by: "Ada Lee",
            recipients: 2,
            note: "For construction",
            transmittal_file: "T-001.pdf",
          },
        ],
      },
    ]);
    expect((await call("synergy_get_issued_file_set", { set_id: "60_1", version: 1 })).data.files.items).toEqual([
      { id: "900_1", name: "plan.pdf", version: 2 },
    ]);
    expect((await call("synergy_get_issued_file_set", { issue_id: "70_1" })).data).toMatchObject({
      set_id: "60_1",
      to: [{ name: "Ada Lee" }],
      transmittal_file: "T-001.pdf",
      files: [{ id: "900_1", name: "plan.pdf", version: 2 }],
    });
    expect((await call("synergy_get_issued_file_set", {})).text).toMatch(/Give set_id/);
  });

  it("saves an issue's zip and its transmittal inside the download folder", async () => {
    const { call } = await connectTestClient(routes, { downloadDir });
    const zip = await call("synergy_download_issue", { issue_id: "70_1" });
    expect(zip.data.saved_to).toBe(path.join(downloadDir, "issue_70_1", "issue_70_1.zip"));
    expect(await readFile(zip.data.saved_to, "utf8")).toBe("zip bytes");
    const transmittal = await call("synergy_download_issue", { issue_id: "70_1", what: "transmittal" });
    expect(transmittal.data.saved_to).toBe(path.join(downloadDir, "issue_70_1", "T-001.pdf"));
  });

  it("says so when an issue has no transmittal", async () => {
    const none = {
      ...routes,
      "GET /api/v1/issued-files/getIssueDetails/70_1": { json: { ...issue, HasTransmittalFile: false } },
    };
    const { call } = await connectTestClient(none, { downloadDir });
    expect((await call("synergy_download_issue", { issue_id: "70_1", what: "transmittal" })).text).toMatch(
      /no transmittal document/,
    );
  });
});

describe("move, copy and rename", () => {
  const writableId = (value: string) => {
    const [number, server] = value.split("_");
    return { _id: Number(number), _server_id: Number(server), _server_guid: TEST_SERVER_GUID, IDString: value };
  };
  const routes = {
    "GET /api/v1/files/900_1": { json: fileRecord },
    "GET /api/v1/folders/500_1/files": { json: page([fileRecord]) },
    "GET /api/v1/folders/600_1/files": { json: page([]) },
    "POST /api/v1/files/move": { json: true },
    "POST /api/v1/files/copy": { json: true },
    "POST /api/v1/files/rename": { json: true },
  };
  const posted = (calls: { method: string; body: unknown }[]) => calls.find((c) => c.method === "POST")?.body;

  it("moves a file under its own name", async () => {
    const { call, calls } = await connectTestClient(routes, on);
    const result = await call("synergy_move_file", { file_id: "900_1", folder_id: "600_1", description: "Filed" });
    expect(posted(calls)).toEqual({
      id: writableId("900_1"),
      folder_id: writableId("600_1"),
      new_name: "plan.pdf",
      description: "Filed",
      restore_if_deleted: false,
      copy_to_new_version: false,
    });
    expect(result.data).toMatchObject({ moved: true, from_folder_id: "500_1", folder_id: "600_1" });
  });

  it("refuses a move or copy onto a name that exists, without changing anything", async () => {
    const { call, calls } = await connectTestClient(routes, on);
    const args = { file_id: "900_1", folder_id: "500_1", description: "x" };
    expect((await call("synergy_move_file", args)).text).toMatch(/already exists in the destination folder/);
    expect((await call("synergy_copy_file", args)).text).toMatch(/already exists in the destination folder/);
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("copies under a new name", async () => {
    const { call, calls } = await connectTestClient(routes, on);
    await call("synergy_copy_file", {
      file_id: "900_1",
      folder_id: "500_1",
      new_name: "plan copy.pdf",
      description: "x",
    });
    expect(calls.find((c) => c.url.pathname.endsWith("/files/copy"))?.body).toMatchObject({
      id: writableId("900_1"),
      folder_id: writableId("500_1"),
      new_name: "plan copy.pdf",
    });
  });

  it("renames in the file's own folder, and guards the extension", async () => {
    const { call, calls } = await connectTestClient(routes, on);
    const refused = await call("synergy_rename_file", { file_id: "900_1", new_name: "plan.dwg", description: "x" });
    expect(refused.text).toMatch(/another extension/);
    expect(calls.some((c) => c.method === "POST")).toBe(false);

    await call("synergy_rename_file", { file_id: "900_1", new_name: "Plan.PDF", description: "Case" });
    expect(posted(calls)).toMatchObject({
      folder_id: writableId("500_1"),
      new_name: "Plan.PDF",
      change_extension: false,
    });

    calls.length = 0;
    await call("synergy_rename_file", {
      file_id: "900_1",
      new_name: "plan.dwg",
      change_extension: true,
      description: "x",
    });
    expect(posted(calls)).toMatchObject({ new_name: "plan.dwg", change_extension: true });
  });
});

describe("synergy_create_job", () => {
  const jobType = {
    attribute_id: id("11_1"),
    type: 4,
    name: "Job Type",
    display_name: "Job Type",
    optional: false,
    value: { _value: "Tender", enum_id: id("7_1"), value_id: id("1_1") },
    enum_items: [
      { value: "Tender", display_name: "Tender", enum_id: id("7_1") },
      { value: "Design", display_name: "Design", enum_id: id("7_1") },
    ],
  };
  const client_ = {
    attribute_id: id("12_1"),
    type: 0,
    name: "Client",
    display_name: null,
    optional: true,
    value: null,
    enum_items: [],
  };
  const routes = (attributes: unknown[]) => ({
    "GET /api/v1/Attributes/getSystemJobAttributes": { json: attributes },
    "POST /api/v1/jobs/create": { json: id("120_1") },
  });
  const posted = (calls: { method: string; body: unknown }[]) =>
    calls.find((c) => c.method === "POST")?.body as { Attributes: unknown[]; ParentJobId: unknown };

  it("creates a sub-job that inherits from its parent, with the server's initial attribute values", async () => {
    const { call, calls } = await connectTestClient(routes([jobType, client_]), on);
    const result = await call("synergy_create_job", { name: "Stage 2", parent_job_id: "100_1" });
    expect(posted(calls)).toMatchObject({
      JobName: "Stage 2",
      JobDescription: "",
      ParentJobId: { IDString: "100_1", _server_guid: TEST_SERVER_GUID },
      InheritsPermissions: true,
      InheritsFileNamingRules: true,
      Attributes: [
        { attribute_id: id("11_1"), type: 4, value: jobType.value },
        { attribute_id: id("12_1"), type: 0, value: null },
      ],
    });
    expect(result.data).toEqual({ created: true, job_id: "120_1", name: "Stage 2", parent_job_id: "100_1" });
  });

  it("sets a choice by its record and a text attribute by its text; no parent means top level", async () => {
    const { call, calls } = await connectTestClient(routes([jobType, client_]), on);
    await call("synergy_create_job", { name: "New client", attributes: { "job type": "design", Client: "Acme" } });
    expect(posted(calls).ParentJobId).toBeNull();
    expect(posted(calls).Attributes).toEqual([
      { attribute_id: id("11_1"), type: 4, value: { _value: "Design", enum_id: id("7_1") } },
      { attribute_id: id("12_1"), type: 0, value: { _value: "Acme" } },
    ]);
  });

  it("names what is wrong with the attributes and creates nothing", async () => {
    const required = { ...jobType, value: null };
    const { call, calls } = await connectTestClient(routes([required, client_]), on);
    expect((await call("synergy_create_job", { name: "x" })).text).toBe(
      'The job attribute "Job Type" is required. Give it in attributes. Allowed values: Tender, Design.',
    );
    expect((await call("synergy_create_job", { name: "x", attributes: { "Job Type": "Build" } })).text).toMatch(
      /"Build" is not a value of the job attribute "Job Type". Allowed values: Tender, Design/,
    );
    expect((await call("synergy_create_job", { name: "x", attributes: { Region: "North" } })).text).toMatch(
      /No job attribute is named "Region". Job attributes: Job Type, Client/,
    );
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });
});
