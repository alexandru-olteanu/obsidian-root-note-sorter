/** Stand-in for the parts of the Obsidian API that main.ts touches: an in-memory vault without a UI. */
export class TAbstractFile {
  constructor(public path: string) {}
  get name() {
    return this.path.split("/").pop()!;
  }
}
export class TFile extends TAbstractFile {
  extension = "md";
  stat = { mtime: 0 };
  text = "";
  get basename() {
    return this.name.replace(/\.md$/, "");
  }
}
export class TFolder extends TAbstractFile {
  children: TAbstractFile[] = [];
  isRoot() {
    return this.path === "/";
  }
}
export const notices: string[] = [];
export class Notice {
  constructor(message: string) {
    notices.push(message);
  }
}
export class Plugin {
  manifest = { dir: "plugin" };
  constructor(public app: unknown) {}
}
export class ItemView {}
export class MarkdownView {}
export class PluginSettingTab {}
export class Setting {}
export const normalizePath = (p: string) => p;

export class FakeVault {
  files = new Map<string, TAbstractFile>();
  adapter = { write: async () => {} };
  folder(path: string): TFolder {
    const f = new TFolder(path);
    this.files.set(path, f);
    this.parentOf(path)?.children.push(f);
    return f;
  }
  note(path: string, text: string): TFile {
    const f = new TFile(path);
    f.text = text;
    this.files.set(path, f);
    this.parentOf(path)?.children.push(f);
    return f;
  }
  /** Moves a folder and what it contains; returns the old and new paths, parent first, as Obsidian reports them. */
  rename(from: string, to: string): [TAbstractFile, string][] {
    const moved = [...this.files.values()].filter((f) => f.path === from || f.path.startsWith(from + "/"));
    return moved.map((f) => {
      const old = f.path;
      this.files.delete(old);
      f.path = to + old.slice(from.length);
      this.files.set(f.path, f);
      return [f, old];
    });
  }
  parentOf(path: string) {
    return this.files.get(path.split("/").slice(0, -1).join("/")) as TFolder | undefined;
  }
  getAbstractFileByPath = (path: string) => this.files.get(path) ?? null;
  getAllLoadedFiles = () => [...this.files.values()];
  getMarkdownFiles = () => this.getAllLoadedFiles().filter((f) => f instanceof TFile);
  cachedRead = async (f: TFile) => f.text;
}
