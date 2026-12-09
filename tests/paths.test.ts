import path from "node:path";
import { describe, expect, it } from "vitest";
import { resolveDownloadPath } from "../src/util/paths.js";

const dir = path.resolve("/data/downloads/900_1_v2");

/** True when `target` is a file directly inside `dir`. */
const isDirectChild = (target: string) => path.dirname(target) === dir && path.basename(target).length > 0;

describe("resolveDownloadPath", () => {
  it("places an ordinary file name inside the folder", () => {
    expect(resolveDownloadPath(dir, "Site Plan rev B.pdf")).toBe(path.join(dir, "Site Plan rev B.pdf"));
  });

  it("keeps names that only look unusual", () => {
    expect(resolveDownloadPath(dir, "report..final.v2.dwg")).toBe(path.join(dir, "report..final.v2.dwg"));
  });

  it.each([
    "../../.ssh/authorized_keys",
    "..\\..\\Windows\\system.ini",
    "/etc/passwd",
    "C:\\Windows\\system.ini",
    "sub/folder/file.txt",
  ])("never lets %s leave the folder", (name) => {
    let result: string | undefined;
    try {
      result = resolveDownloadPath(dir, name);
    } catch {
      return; // refusing is an acceptable answer
    }
    expect(isDirectChild(result)).toBe(true);
  });

  it.each(["", ".", "..", "   ", "/"])("refuses %j, which names no file", (name) => {
    expect(() => resolveDownloadPath(dir, name)).toThrow();
  });
});
