import { createWriteStream } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { resolveDownloadPath } from "./paths.js";

/**
 * Saves a server response as `<downloadDir>/<subFolder>/<fileName>` and returns the path.
 * The sub-folder keeps same-named files from different places from overwriting each other.
 */
export async function saveDownload(
  response: Response,
  downloadDir: string,
  subFolder: string,
  fileName: string,
): Promise<string> {
  const safeFolder = subFolder.replace(/[^A-Za-z0-9_-]/g, "_");
  const target = resolveDownloadPath(path.join(downloadDir, safeFolder), fileName);
  if (!response.body) throw new Error("The 12d Synergy server returned an empty download.");
  await mkdir(path.dirname(target), { recursive: true });
  await pipeline(Readable.fromWeb(response.body), createWriteStream(target));
  return target;
}
