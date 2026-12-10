import { openAsBlob } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import path from "node:path";

export const MAX_UPLOAD_BYTES = 200 * 1024 * 1024;

export interface LocalFile {
  content: Blob;
  name: string;
  lastModified: Date;
  size: number;
}

/** True when `file` is inside `folder`. Both are resolved through links first, so a link cannot point outside. */
async function isInside(folder: string, file: string): Promise<boolean> {
  const root = await realpath(folder).catch(() => null);
  if (!root) return false;
  const relative = path.relative(root, await realpath(file));
  return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
}

/**
 * Opens a file on this machine for upload, refusing anything that is not one regular file of a sane size.
 * With `uploadDir`, the file must also be inside that folder.
 */
export async function openLocalFile(localPath: string, uploadDir?: string): Promise<LocalFile> {
  if (!path.isAbsolute(localPath)) throw new Error(`Give the full path of the file to upload, not "${localPath}".`);
  const info = await stat(localPath).catch(() => null);
  if (!info) throw new Error(`No file exists at ${localPath}.`);
  if (uploadDir && !(await isInside(uploadDir, localPath))) {
    throw new Error(
      `Uploads are limited to files inside ${uploadDir} (SYNERGY_UPLOAD_DIR). ${localPath} is outside it.`,
    );
  }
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
