import path from "node:path";

/**
 * Returns the absolute path where a downloaded file should be saved: `fileName` placed directly
 * inside `directory`.
 *
 * `fileName` comes from the 12d Synergy server, so it is untrusted. Any folder part is dropped
 * (on either separator, since the server runs on Windows), and a name that points at no file is refused.
 */
export function resolveDownloadPath(directory: string, fileName: string): string {
  const name = (fileName.split(/[/\\]/).pop() ?? "").trim();
  if (name === "" || name === "." || name === "..") {
    throw new Error(`Cannot save a file named "${fileName}".`);
  }
  const root = path.resolve(directory);
  const target = path.join(root, name);
  if (path.dirname(target) !== root) {
    throw new Error(`"${fileName}" would be saved outside the download folder.`);
  }
  return target;
}
