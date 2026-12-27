import { type App, Notice, TFile, TFolder } from "obsidian";
import { exclusiveAttachments } from "./attachments";

function refCount(app: App, path: string): number {
  return Object.values(app.metadataCache.resolvedLinks).filter((links) => links[path]).length;
}

function embeddedPaths(app: App, file: TFile): string[] {
  const embeds = app.metadataCache.getFileCache(file)?.embeds ?? [];
  return embeds
    .map((e) => app.metadataCache.getFirstLinkpathDest(e.link.split("#")[0], file.path)?.path)
    .filter((p): p is string => !!p);
}

/**
 * Moves a note into `dest`, together with the attachments only it uses.
 * Moves nothing and returns false if the destination is gone or any target name is taken.
 */
export async function moveNote(app: App, file: TFile, dest: string, watchedFolder: string): Promise<boolean> {
  const vault = app.vault;
  if (!(vault.getAbstractFileByPath(dest) instanceof TFolder)) {
    new Notice(`Root Note Sorter: folder "${dest}" no longer exists.`);
    return false;
  }
  const attachments = exclusiveAttachments(embeddedPaths(app, file), (p) => refCount(app, p), watchedFolder);
  const moves: [string, string][] = [
    ...attachments.map((p): [string, string] => [p, `${dest}/attachments/${p.split("/").pop()}`]),
    [file.path, `${dest}/${file.name}`],
  ];
  const taken = moves.find(([, to]) => vault.getAbstractFileByPath(to));
  if (taken) {
    new Notice(`Root Note Sorter: "${taken[1]}" already exists. Nothing was moved.`);
    return false;
  }
  if (attachments.length && !vault.getAbstractFileByPath(`${dest}/attachments`)) {
    await vault.createFolder(`${dest}/attachments`);
  }
  for (const [from, to] of moves) {
    const f = vault.getAbstractFileByPath(from);
    if (f) await app.fileManager.renameFile(f, to);
  }
  return true;
}
