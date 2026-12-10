import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connectTestClient, id, page, TEST_SERVER_GUID } from "./helpers.js";

const MODIFY_TOOLS = [
  "synergy_cancel_checkout",
  "synergy_checkin_file",
  "synergy_checkout_file",
  "synergy_copy_file",
  "synergy_create_folder",
  "synergy_create_job",
  "synergy_create_task",
  "synergy_delete_file",
  "synergy_delete_task",
  "synergy_move_file",
  "synergy_rename_file",
  "synergy_restore_file",
  "synergy_upload_file",
];

const fileRecord = {
  ID: id("900_1"),
  FileName: "plan.pdf",
  FolderID: id("500_1"),
  Path: "Job/Folder/plan.pdf",
  State: "Normal",
  LatestVersion: 2,
  Size: 10,
  SizeReadable: "10 B",
  FileType: "PDF",
  IsCheckedOut: false,
  LastChangedBy: "Someone",
  LastChangedTime: "2026-03-03T00:00:00",
};

const on = { allowModify: true };
const emptyFolder = { "GET /api/v1/folders/500_1/files": { json: page([]) } };
const uploadRoutes = { ...emptyFolder, "POST /api/v1/files/upload": { json: true } };
let dir = "";
let localFile = "";

beforeAll(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "synergy-modify-"));
  localFile = path.join(dir, "local name.pdf");
  await writeFile(localFile, "new content");
});
afterAll(() => rm(dir, { recursive: true, force: true }));

describe("the modify flag", () => {
  it("registers no modify tool when off, and a call to one is rejected", async () => {
    const { client, call, calls } = await connectTestClient({});
    const names = (await client.listTools()).tools.map((tool) => tool.name);
    expect(names.filter((name) => MODIFY_TOOLS.includes(name))).toEqual([]);
    const attempt = await call("synergy_delete_file", { file_id: "900_1", description: "x" }).catch(() => ({
      isError: true,
    }));
    expect(attempt.isError).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it("registers every modify tool when on, none marked read-only, and never a purge", async () => {
    const { client } = await connectTestClient({}, on);
    const { tools } = await client.listTools();
    const modify = tools.filter((tool) => MODIFY_TOOLS.includes(tool.name));
    expect(modify.map((tool) => tool.name).sort()).toEqual(MODIFY_TOOLS);
    expect(modify.every((tool) => tool.annotations?.readOnlyHint === false)).toBe(true);
    expect(
      modify
        .filter((tool) => tool.annotations?.destructiveHint)
        .map((tool) => tool.name)
        .sort(),
    ).toEqual(["synergy_delete_file", "synergy_delete_task"]);
    expect(tools.some((tool) => /purge/i.test(tool.name))).toBe(false);
  });

  it("never calls the purge route, whatever tool runs", async () => {
    const { call, calls } = await connectTestClient(
      { "GET /api/v1/files/900_1": { json: fileRecord }, "POST /api/v1/files/delete": { json: true } },
      on,
    );
    await call("synergy_delete_file", { file_id: "900_1", description: "wrong file" });
    expect(calls.some((c) => /purge/i.test(c.url.pathname))).toBe(false);
  });
});

describe("synergy_upload_file", () => {
  it("sends the file and an add-file model for the folder", async () => {
    const { call, calls } = await connectTestClient(uploadRoutes, on);
    const result = await call("synergy_upload_file", {
      folder_id: "500_1",
      local_path: localFile,
      description: "First issue",
    });
    expect(result.data).toEqual({ uploaded: true, folder_id: "500_1", file_name: "local name.pdf", bytes: 11 });
    const upload = calls.find((c) => c.form);
    expect(upload?.form).toMatchObject({ fileName: "local name.pdf", fileText: "new content" });
    expect(upload?.form?.model).toMatchObject({
      operation: 0,
      id: { _id: 500, _server_id: 1, _server_guid: TEST_SERVER_GUID, IDString: "500_1" },
      file_name: "local name.pdf",
      description: "First issue",
      keep_check_out: false,
      increase_version: false,
    });
    expect(upload?.headers["Content-Type"]).toBeUndefined(); // fetch must set the multipart boundary itself
  });

  it("refuses a name that exists, unless a new version is asked for", async () => {
    const taken = { ...uploadRoutes, "GET /api/v1/folders/500_1/files": { json: page([fileRecord]) } };
    const { call, calls } = await connectTestClient(taken, on);
    const args = { folder_id: "500_1", local_path: localFile, file_name: "PLAN.pdf", description: "Rev B" };
    const refused = await call("synergy_upload_file", args);
    expect(refused.text).toMatch(/already exists in this folder \(file 900_1, version 2\)/);
    expect(calls.some((c) => c.form)).toBe(false);

    const versioned = await call("synergy_upload_file", { ...args, new_version_if_exists: true });
    expect(versioned.data).toMatchObject({ uploaded: true, file_id: "900_1" });
    expect(calls.find((c) => c.form)?.form?.model).toMatchObject({ file_name: "PLAN.pdf", increase_version: true });
  });

  it("sends an ID from another server without this server's GUID", async () => {
    const routes = {
      "GET /api/v1/folders/500_2/files": { json: page([]) },
      "POST /api/v1/files/upload": { json: true },
    };
    const { call, calls } = await connectTestClient(routes, on);
    await call("synergy_upload_file", { folder_id: "500_2", local_path: localFile, description: "x" });
    expect(calls.find((c) => c.form)?.form?.model.id).toEqual({ _id: 500, _server_id: 2, IDString: "500_2" });
  });

  it("can rename the file", async () => {
    const { call, calls } = await connectTestClient(uploadRoutes, on);
    await call("synergy_upload_file", {
      folder_id: "500_1",
      local_path: localFile,
      file_name: "plan.pdf",
      description: "Rev B",
      new_version_if_exists: true,
    });
    expect(calls.find((c) => c.form)?.form?.model).toMatchObject({ file_name: "plan.pdf", increase_version: true });
  });

  it("refuses a relative path, a missing file and a folder without contacting the server", async () => {
    const { call, calls } = await connectTestClient({}, on);
    expect(
      (await call("synergy_upload_file", { folder_id: "500_1", local_path: "plan.pdf", description: "x" })).text,
    ).toMatch(/full path/);
    expect(
      (
        await call("synergy_upload_file", {
          folder_id: "500_1",
          local_path: path.join(dir, "nope.pdf"),
          description: "x",
        })
      ).text,
    ).toMatch(/No file exists/);
    expect((await call("synergy_upload_file", { folder_id: "500_1", local_path: dir, description: "x" })).text).toMatch(
      /is not a file/,
    );
    expect(calls).toHaveLength(0);
  });

  it("with an upload folder set, uploads only files inside it, links resolved", async () => {
    const outbox = path.join(dir, "outbox");
    await mkdir(outbox, { recursive: true });
    const inside = path.join(outbox, "ok.pdf");
    await writeFile(inside, "fine");
    const link = path.join(outbox, "link.pdf");
    await symlink(localFile, link).catch(() => undefined);
    const { call, calls } = await connectTestClient(
      { ...uploadRoutes, "GET /api/v1/files/900_1": { json: fileRecord } },
      { ...on, uploadDir: outbox },
    );
    const upload = (local_path: string) =>
      call("synergy_upload_file", { folder_id: "500_1", local_path, description: "x" });

    expect((await upload(localFile)).text).toMatch(
      /Uploads are limited to files inside .*outbox \(SYNERGY_UPLOAD_DIR\)/,
    );
    expect((await upload(link)).text).toMatch(/is outside it/);
    expect((await upload(path.join(outbox, "..", "local name.pdf"))).text).toMatch(/is outside it/);
    expect(calls.some((c) => c.form)).toBe(false);

    expect((await upload(inside)).data).toMatchObject({ uploaded: true, file_name: "ok.pdf" });
    const checkIn = await call("synergy_checkin_file", { file_id: "900_1", local_path: localFile, description: "x" });
    expect(checkIn.text).toMatch(/is outside it/);
  });

  it("reports a refusal when the server answers false", async () => {
    const { call } = await connectTestClient({ ...emptyFolder, "POST /api/v1/files/upload": { json: false } }, on);
    const result = await call("synergy_upload_file", { folder_id: "500_1", local_path: localFile, description: "x" });
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/did not accept the upload/);
  });
});

describe("check-out workflow", () => {
  it("checks out, checks in under the file's own name, and cancels", async () => {
    const { call, calls } = await connectTestClient(
      {
        "GET /api/v1/files/900_1": { json: fileRecord },
        "POST /api/v1/files/900_1/checkout": { json: { Success: true, File: { ...fileRecord, IsCheckedOut: true } } },
        "POST /api/v1/files/upload": { json: true },
        "POST /api/v1/files/900_1/cancelCheckout": { json: true },
      },
      on,
    );
    expect((await call("synergy_checkout_file", { file_id: "900_1" })).data.file.checked_out).toBe(true);

    const checkedIn = await call("synergy_checkin_file", {
      file_id: "900_1",
      local_path: localFile,
      description: "Rev C",
      keep_checked_out: true,
    });
    expect(checkedIn.data).toMatchObject({ checked_in: true, file_name: "plan.pdf", previous_version: 2 });
    const upload = calls.find((c) => c.form);
    expect(upload?.form?.fileName).toBe("plan.pdf");
    expect(upload?.form?.model).toMatchObject({
      operation: 3,
      id: { IDString: "900_1" },
      keep_check_out: true,
      description: "Rev C",
    });

    expect((await call("synergy_cancel_checkout", { file_id: "900_1" })).data).toEqual({
      check_out_cancelled: true,
      file_id: "900_1",
    });
  });

  it("reports a check-out the server refuses", async () => {
    const { call } = await connectTestClient(
      { "POST /api/v1/files/900_1/checkout": { json: { Success: false, File: null } } },
      on,
    );
    expect((await call("synergy_checkout_file", { file_id: "900_1" })).text).toMatch(/did not check out the file/);
  });
});

describe("delete and restore", () => {
  const routes = {
    "GET /api/v1/files/900_1": { json: fileRecord },
    "POST /api/v1/files/delete": { json: true },
    "POST /api/v1/files/restore": { json: true },
  };

  it("marks the file deleted and says how to undo it", async () => {
    const { call, calls } = await connectTestClient(routes, on);
    const result = await call("synergy_delete_file", { file_id: "900_1", description: "Superseded" });
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({
      id: { _id: 900, _server_id: 1, _server_guid: TEST_SERVER_GUID, IDString: "900_1" },
      description: "Superseded",
    });
    expect(result.data).toMatchObject({ deleted: true, file_name: "plan.pdf", undo: "synergy_restore_file" });
  });

  it("restores into the folder the file was in", async () => {
    const { call, calls } = await connectTestClient(routes, on);
    const result = await call("synergy_restore_file", { file_id: "900_1", description: "Deleted by mistake" });
    expect(calls.find((c) => c.method === "POST")?.body).toMatchObject({
      id: { IDString: "900_1" },
      folder_id: { IDString: "500_1" },
    });
    expect(result.data).toMatchObject({ restored: true, folder_id: "500_1" });
  });

  it("requires a change description", async () => {
    const { call, calls } = await connectTestClient(routes, on);
    expect((await call("synergy_delete_file", { file_id: "900_1", description: "" })).isError).toBe(true);
    expect(calls).toHaveLength(0);
  });
});

describe("synergy_create_folder", () => {
  it("looks up the job from the parent folder", async () => {
    const { call, calls } = await connectTestClient(
      {
        "GET /api/v1/folders/500_1/items": {
          json: { FolderID: id("500_1"), ParentFolderID: null, JobID: id("100_1"), SubFolders: [] },
        },
        "POST /api/v1/folders/create": { json: id("777_1") },
      },
      on,
    );
    const result = await call("synergy_create_folder", { name: "05 Survey", parent_folder_id: "500_1" });
    expect(calls.find((c) => c.method === "POST")?.body).toMatchObject({
      job_id: { IDString: "100_1" },
      parent_folder_id: { IDString: "500_1" },
      folder_name: "05 Survey",
      inherit_permission: true,
    });
    expect(result.data).toMatchObject({ created: true, folder_id: "777_1", job_id: "100_1" });
  });

  it("creates a top-level folder from a job ID alone, and needs one of the two", async () => {
    const { call, calls } = await connectTestClient({ "POST /api/v1/folders/create": { json: id("778_1") } }, on);
    await call("synergy_create_folder", { name: "Top", job_id: "100_1" });
    expect(calls.find((c) => c.method === "POST")?.body).toMatchObject({
      job_id: { IDString: "100_1" },
      parent_folder_id: null,
    });
    expect((await call("synergy_create_folder", { name: "Nowhere" })).text).toMatch(/parent_folder_id, or job_id/);
  });
});

describe("tasks", () => {
  const types = [
    { task_type_id: id("3_1"), name: "RFI" },
    { task_type_id: id("4_1"), name: "Action" },
  ];
  const states = [
    { id: id("21_1"), name: "In progress", sort_order: 2 },
    { id: id("20_1"), name: "New", sort_order: 1 },
  ];
  const routes = {
    "GET /api/v1/tasks/getTaskTypes": { json: types },
    "GET /api/v1/tasks/getInitialTaskStates": { json: states },
    "POST /api/v1/tasks": { json: id("4410_1") },
    "DELETE /api/v1/tasks": { json: true },
    "GET /api/v1/tasks/getTaskList": { json: [] },
  };

  it("creates a task in the first initial state of the named type", async () => {
    const { call, calls } = await connectTestClient(routes, on);
    const result = await call("synergy_create_task", { job_id: "100_1", name: "Confirm levels", task_type: "rfi" });
    expect(
      calls.find((c) => c.url.pathname.endsWith("getInitialTaskStates"))?.url.searchParams.get("task_type_id"),
    ).toBe("3_1");
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({
      name: "Confirm levels",
      description: "",
      project_id: { _id: 100, _server_id: 1, _server_guid: TEST_SERVER_GUID, IDString: "100_1" },
      task_type_id: id("3_1"),
      task_state: { id: id("20_1"), name: "New" },
      parent_item_id: null,
    });
    expect(result.data).toMatchObject({ created: true, task_id: "4410_1", task_type: "RFI", state: "New" });
  });

  it("lists the task types when the type is missing or unknown", async () => {
    const { call, calls } = await connectTestClient(routes, on);
    expect((await call("synergy_create_task", { job_id: "100_1", name: "x" })).text).toBe(
      "Give a task_type. Available: RFI, Action.",
    );
    expect((await call("synergy_create_task", { job_id: "100_1", name: "x", task_type: "Defect" })).text).toMatch(
      /No task type is named "Defect"/,
    );
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("deletes a task with a reason, and the next listing is fetched fresh", async () => {
    const { call, calls } = await connectTestClient(routes, on);
    await call("synergy_list_tasks", { job_id: "100_1" });
    const result = await call("synergy_delete_task", { task_id: "4410_1", reason: "Duplicate" });
    const request = calls.find((c) => c.method === "DELETE");
    expect(request?.url.searchParams.get("task_id")).toBe("4410_1");
    expect(request?.url.searchParams.get("description")).toBe("Duplicate");
    expect(result.data).toEqual({ deleted: true, task_id: "4410_1" });
    await call("synergy_list_tasks", { job_id: "100_1" });
    expect(calls.filter((c) => c.url.pathname.endsWith("getTaskList"))).toHaveLength(2);
  });
});
