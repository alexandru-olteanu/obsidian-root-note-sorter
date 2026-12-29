export type Existing = { path: string; reason: string };
/** A folder to create inside `parent`. `name` has no number; that is added when it is shown or created. */
export type NewFolder = { parent: string; name: string; reason: string };
export type Suggestion = Existing | NewFolder;

export type NoteState = {
  hash: string;
  words: number;
  suggestions: Suggestion[];
  /** Kept whole so they can be restored. */
  rejected?: Suggestion[];
  /** Word count at the last rejection. */
  rejectedAtWords?: number;
};

/** Words a note must gain after its last rejection before its rejections are forgotten. */
const WORDS_TO_FORGET = 15;

const FRONTMATTER = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/;

export function body(text: string): string {
  return text.replace(FRONTMATTER, "");
}

export function countWords(text: string): number {
  return body(text).split(/\s+/).filter(Boolean).length;
}

/** FNV-1a hash of the note body, as hex. */
export function hash(text: string): string {
  let h = 0x811c9dc5;
  for (const ch of body(text)) {
    h ^= ch.codePointAt(0)!;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16);
}

export function isWatched(path: string, watchedFolder: string, ignoredNotes: string[]): boolean {
  if (!path.endsWith(".md")) return false;
  const slash = path.lastIndexOf("/");
  const folder = slash === -1 ? "" : path.slice(0, slash);
  const name = path.slice(slash + 1);
  return folder === watchedFolder && !ignoredNotes.includes(name);
}

export function needsClassification(text: string, prev: NoteState | undefined, minWords: number): boolean {
  return countWords(text) >= minWords && hash(text) !== prev?.hash;
}

/** Identifies a suggestion. Claude also sees it, in the list of rejected ones. */
export function suggestionKey(s: Suggestion): string {
  return "path" in s ? s.path : `new folder "${s.name.toLowerCase()}" in ${s.parent}`;
}

function unique(suggestions: Suggestion[]): Suggestion[] {
  return [...new Map(suggestions.map((s) => [suggestionKey(s), s])).values()];
}

/** Suggestions to show: not rejected, and their folder (or the new folder's parent) still exists. */
export function visible(s: NoteState, folderExists: (path: string) => boolean): Suggestion[] {
  const rejected = new Set(s.rejected?.map(suggestionKey));
  return s.suggestions.filter((x) => !rejected.has(suggestionKey(x)) && folderExists("path" in x ? x.path : x.parent));
}

/** `words` is the note's current length, which may differ from its length at the last result. */
export function reject(s: NoteState, suggestions: Suggestion[], words = s.words): void {
  s.rejected = unique([...activeRejections(s, words), ...suggestions]);
  s.rejectedAtWords = words;
}

/** Rejected suggestions that `restore` can bring back to view. */
export function restorable(s: NoteState, folderExists: (path: string) => boolean): Suggestion[] {
  return visible({ ...s, suggestions: s.rejected ?? [], rejected: undefined }, folderExists);
}

/** Brings rejected suggestions back, after the current ones. */
export function restore(s: NoteState): void {
  s.suggestions = unique([...s.suggestions, ...(s.rejected ?? [])]);
  delete s.rejected;
  delete s.rejectedAtWords;
}

/** Rejections that still count once the note has `words` words. */
export function activeRejections(s: NoteState | undefined, words: number): Suggestion[] {
  if (!s?.rejected || s.rejectedAtWords === undefined) return [];
  return words >= s.rejectedAtWords + WORDS_TO_FORGET ? [] : s.rejected;
}

/** Points suggestions at a folder's new path after it, or a folder above it, was renamed or moved. */
export function renameFolder(s: NoteState, from: string, to: string): void {
  const moved = (p: string) => (p === from || p.startsWith(`${from}/`) ? to + p.slice(from.length) : p);
  const update = (x: Suggestion): Suggestion =>
    "path" in x ? { ...x, path: moved(x.path) } : { ...x, parent: moved(x.parent) };
  s.suggestions = s.suggestions.map(update);
  if (s.rejected) s.rejected = s.rejected.map(update);
}

/** True when the note had suggestions but all their folders are gone, so it needs new ones. */
export function isOrphaned(s: NoteState, folderExists: (path: string) => boolean): boolean {
  return s.suggestions.length > 0 && visible({ ...s, rejected: undefined }, folderExists).length === 0;
}

/**
 * State after a Claude result, keeping the rejections that still count. `sent` is what Claude was told to
 * avoid; whatever the user restored during the call is added back, since the result can't contain it.
 */
export function applyResult(
  prev: NoteState | undefined,
  hash: string,
  words: number,
  suggestions: Suggestion[],
  sent: Suggestion[] = [],
): NoteState {
  const rejected = activeRejections(prev, words);
  const stillRejected = new Set(prev?.rejected?.map(suggestionKey));
  const restored = prev ? sent.filter((s) => !stillRejected.has(suggestionKey(s))) : [];
  return { hash, words, suggestions: unique([...suggestions, ...restored]), ...(rejected.length && { rejected, rejectedAtWords: prev?.rejectedAtWords }) };
}

/** A Claude result still applies if the note exists (text defined) and its body is unchanged. */
export function resultApplies(startHash: string, currentText: string | undefined): boolean {
  return currentText !== undefined && hash(currentText) === startHash;
}

/** Folder path as typed in settings, without stray spaces or slashes. */
export function normalizeFolder(p: string): string {
  return p.trim().split("/").filter(Boolean).join("/");
}
