export type FolderInfo = { path: string; noteTitles: string[] };

export type IndexOptions = {
  minDepth: number;
  maxDepth: number;
  excludedFolderNames: string[];
  excludedPaths: string[];
  titlesPerDestination: number;
};

function isExcluded(path: string, o: IndexOptions): boolean {
  const segments = path.split("/");
  if (segments.length < o.minDepth || segments.length > o.maxDepth) return true;
  if (segments.some((s) => o.excludedFolderNames.includes(s))) return true;
  return o.excludedPaths.some((p) => path === p || path.startsWith(p + "/"));
}

export function buildDestinations(folders: FolderInfo[], o: IndexOptions): FolderInfo[] {
  return folders
    .filter((f) => !isExcluded(f.path, o))
    .map((f) => ({ path: f.path, noteTitles: f.noteTitles.slice(0, o.titlesPerDestination) }))
    .sort((a, b) => a.path.localeCompare(b.path));
}

export function renderIndex(destinations: FolderInfo[]): string {
  return destinations
    .map((d) => (d.noteTitles.length ? `${d.path} — ${d.noteTitles.join("; ")}` : d.path))
    .join("\n");
}

/** Index options from settings; the watched folder is never a destination. */
export function indexOptions(s: IndexOptions & { watchedFolder: string }): IndexOptions {
  return { ...s, excludedPaths: s.watchedFolder ? [...s.excludedPaths, s.watchedFolder] : s.excludedPaths };
}
