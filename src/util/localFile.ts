import { openAsBlob } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";

export const MAX_UPLOAD_BYTES = 200 * 1024 * 1024;

export interface LocalFile {
  content: Blob;
  name: string;
  lastModified: Date;
  size: number;
}

/** Opens a file on this machine for upload, refusing anything that is not one regular file of a sane size. */
export async function openLocalFile(localPath: string): Promise<LocalFile> {
  if (!path.isAbsolute(localPath)) throw new Error(`Give the full path of the file to upload, not "${localPath}".`);
  const info = await stat(localPath).catch(() => null);
  if (!info) throw new Error(`No file exists at ${localPath}.`);
  if (!info.isFile()) throw new Error(`${localPath} is not a file.`);
  if (info.size > MAX_UPLOAD_BYTES) {
    throw new Error(`${localPath} is larger than the ${MAX_UPLOAD_BYTES / (1024 * 1024)} MB upload limit.`);
  }
  return {
    content: await openAsBlob(localPath),
    name: path.basename(localPath),
    lastModified: info.mtime,
    size: info.size,
  };
}
