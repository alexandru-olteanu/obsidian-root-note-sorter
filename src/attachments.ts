/**
 * Attachments that should travel with a note: non-Markdown embeds stored in the
 * watched folder's `attachments/` subfolder and referenced by no other note.
 * `refCount` returns how many notes link to a path.
 */
export function exclusiveAttachments(
  embeds: string[],
  refCount: (path: string) => number,
  watchedFolder: string,
): string[] {
  const dir = watchedFolder ? `${watchedFolder}/attachments/` : "attachments/";
  const inDir = (p: string) => p.startsWith(dir) && !p.slice(dir.length).includes("/");
  return [...new Set(embeds)].filter((p) => !p.endsWith(".md") && inDir(p) && refCount(p) === 1);
}
