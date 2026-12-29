export type Existing = { path: string; reason: string };
/** A folder to create inside `parent`. `name` has no number; that is added when it is shown or created. */
export type NewFolder = { parent: string; name: string; reason: string };
export type Suggestion = Existing | NewFolder;

export type NoteState = {
  hash: string;
  words: number;
  suggestions: Existing[];
  dismissedAtWords?: number;
};

/** Words a note must gain after a dismissal before its suggestions show again. */
export const WORDS_TO_RESHOW = 15;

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

export function isVisible(s: NoteState): boolean {
  if (s.suggestions.length === 0) return false;
  return s.dismissedAtWords === undefined || s.words >= s.dismissedAtWords + WORDS_TO_RESHOW;
}

/** A Claude result still applies if the note exists (text defined) and its body is unchanged. */
export function resultApplies(startHash: string, currentText: string | undefined): boolean {
  return currentText !== undefined && hash(currentText) === startHash;
}

/** Folder path as typed in settings, without stray spaces or slashes. */
export function normalizeFolder(p: string): string {
  return p.trim().split("/").filter(Boolean).join("/");
}
