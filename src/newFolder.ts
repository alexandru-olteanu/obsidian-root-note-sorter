import type { NewFolder } from "./note";

const NUMBER = /^(\d+)\.(\d+)\s+/;
/** "41 Banking"; up to three digits, so that years don't count. */
const PLAIN_NUMBER = /^\d{1,3}\s+/;

/** Folder name as proposed by Claude, without a number or characters that names can't have. */
export function cleanName(raw: string): string {
  return raw
    .replace(/[\\/:*?"<>|#^[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(NUMBER, "")
    .replace(/^[.\s]+/, "");
}

function split(path: string): { parent: string; name: string } {
  const slash = path.lastIndexOf("/");
  return { parent: path.slice(0, Math.max(slash, 0)), name: path.slice(slash + 1) };
}

/**
 * Folders that can get a subfolder without going past `maxDepth`. Folders whose subfolders have plain
 * numbers ("41 Banking") are skipped: those are fixed categories, and a new one is not ours to propose.
 */
export function parentPaths(paths: Iterable<string>, maxDepth: number): string[] {
  const all = [...paths];
  const withCategories = new Set(all.map(split).filter((x) => PLAIN_NUMBER.test(x.name)).map((x) => x.parent));
  return all.filter((p) => p.split("/").length < maxDepth && !withCategories.has(p));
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
  const wanted = folder.name.toLowerCase();
  return [...paths].find((p) => {
    const { parent, name } = split(p);
    if (parent !== folder.parent) return false;
    return [name, name.replace(NUMBER, ""), name.replace(PLAIN_NUMBER, "")].some((n) => n.toLowerCase() === wanted);
  });
}

/** Where a note filed under `folder` goes. `siblings` are the names of the parent's subfolders. */
export function targetPath(folder: NewFolder, siblings: string[]): { path: string; exists: boolean } {
  const existing = findExisting(folder, siblings.map((s) => `${folder.parent}/${s}`));
  if (existing) return { path: existing, exists: true };
  return { path: `${folder.parent}/${numberedName(folder.name, siblings)}`, exists: false };
}
