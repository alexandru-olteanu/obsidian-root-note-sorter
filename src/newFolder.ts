import type { NewFolder } from "./note";

const NUMBER = /^(\d+)\.(\d+)\s+/;

/** Folder name as proposed by Claude, without a number or characters that names can't have. */
export function cleanName(raw: string): string {
  return raw
    .replace(/[\\/:*?"<>|#^[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(NUMBER, "")
    .replace(/^[.\s]+/, "");
}

/** Folders that can get a subfolder without going past `maxDepth`. */
export function parentPaths(paths: Iterable<string>, maxDepth: number): string[] {
  return [...paths].filter((p) => p.split("/").length < maxDepth);
}

/** Follows the siblings' numbering ("41.13 X" → "41.14 name"); without numbered siblings, just the name. */
export function numberedName(name: string, siblings: string[]): string {
  const numbers = siblings.map((s) => NUMBER.exec(s)).filter((m) => m !== null);
  if (numbers.length === 0) return name;
  const [, prefix, last] = numbers.reduce((a, b) => (Number(b[2]) > Number(a[2]) ? b : a));
  return `${prefix}.${String(Number(last) + 1).padStart(last.length, "0")} ${name}`;
}

/** The subfolder of `folder.parent` that already has this name, whatever its number. */
export function findExisting(folder: NewFolder, paths: Iterable<string>): string | undefined {
  const prefix = `${folder.parent}/`;
  return [...paths].find(
    (p) => p.startsWith(prefix) && p.slice(prefix.length).replace(NUMBER, "").toLowerCase() === folder.name.toLowerCase(),
  );
}

/** Where a note filed under `folder` goes. `siblings` are the names of the parent's subfolders. */
export function targetPath(folder: NewFolder, siblings: string[]): { path: string; exists: boolean } {
  const existing = findExisting(folder, siblings.map((s) => `${folder.parent}/${s}`));
  if (existing) return { path: existing, exists: true };
  return { path: `${folder.parent}/${numberedName(folder.name, siblings)}`, exists: false };
}
