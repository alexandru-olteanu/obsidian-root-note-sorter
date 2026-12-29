import { MarkdownView, normalizePath, Notice, Plugin, TAbstractFile, TFile, TFolder } from "obsidian";
import { type Actions, renderBar, type Shown } from "./bar";
import { buildArgs, buildInput, expandHome, nodeSpawn, parseOutput, serial, TIMEOUT_MS } from "./claude";
import { buildDestinations, indexOptions, renderIndex } from "./destinations";
import { moveNote } from "./mover";
import { parentPaths, targetPath } from "./newFolder";
import {
  activeRejections,
  applyResult,
  countWords,
  hash,
  isOrphaned,
  isWatched,
  needsClassification,
  type NoteState,
  reject,
  renameFolder,
  restorable,
  restore,
  resultApplies,
  type Suggestion,
  suggestionKey,
  visible,
} from "./note";
import { isHidden, QUEUE_VIEW, QueueView } from "./queueView";
import { DEFAULT_SETTINGS, type Settings, SorterSettingTab } from "./settings";

type Index = { text: string; paths: Set<string> };

export default class RootNoteSorter extends Plugin {
  settings: Settings = DEFAULT_SETTINGS;
  private states = new Map<string, NoteState>();
  private timers = new Map<string, number>();
  /** Notes the user asked new suggestions for, until Claude answers. */
  private asking = new Set<string>();
  private run = serial();
  private index: Index | null = null;
  private failed = false;
  private unloaded = false;
  private statusEl!: HTMLElement;

  async onload(): Promise<void> {
    this.settings = { ...DEFAULT_SETTINGS, ...(await this.loadData()) };
    await this.loadState();
    this.addSettingTab(new SorterSettingTab(this.app, this));
    this.registerView(QUEUE_VIEW, (leaf) => new QueueView(leaf, (f) => void this.app.workspace.getLeaf().openFile(f)));
    this.addCommand({ id: "open-queue", name: "Open notes to sort", callback: () => void this.openQueue() });
    this.statusEl = this.addStatusBarItem();
    this.statusEl.addClass("mod-clickable");
    this.statusEl.onClickEvent(() => void this.openQueue());
    this.app.workspace.onLayoutReady(() => this.start());
  }

  onunload(): void {
    this.unloaded = true;
    for (const t of this.timers.values()) window.clearTimeout(t);
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      if (leaf.view instanceof MarkdownView) renderBar(leaf.view);
    }
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
    this.index = null;
    this.scanAll();
    this.refresh();
  }

  private start(): void {
    for (const path of this.states.keys()) if (!this.watchedFile(path)) this.states.delete(path);
    this.scanAll(true);
    const { vault, workspace } = this.app;
    this.registerEvent(vault.on("modify", (f) => this.isWatched(f.path) && this.schedule(f.path)));
    this.registerEvent(vault.on("create", (f) => this.onTreeChange(f)));
    this.registerEvent(vault.on("delete", (f) => this.onTreeChange(f)));
    this.registerEvent(vault.on("rename", (f, oldPath) => this.onTreeChange(f, oldPath)));
    this.registerEvent(workspace.on("active-leaf-change", () => this.refresh()));
    this.registerEvent(workspace.on("file-open", () => this.refresh()));
    this.refresh();
  }

  /** Schedules every watched note; at startup, notes idle long enough are classified right away. */
  private scanAll(startup = false): void {
    const idleMs = this.settings.idleSeconds * 1000;
    for (const file of this.app.vault.getMarkdownFiles()) {
      if (!this.isWatched(file.path)) continue;
      this.schedule(file.path, startup ? Math.max(0, idleMs - (Date.now() - file.stat.mtime)) : idleMs);
    }
  }

  private isWatched(path: string): boolean {
    return isWatched(path, this.settings.watchedFolder, this.settings.ignoredNotes);
  }

  private watchedFile(path: string): TFile | null {
    const f = this.app.vault.getAbstractFileByPath(path);
    return f instanceof TFile && this.isWatched(path) ? f : null;
  }

  /** Any create, delete or rename: drop the cached index, re-key note state, and (re)schedule watched notes. */
  private onTreeChange(file: TAbstractFile, oldPath?: string): void {
    this.index = null;
    const key = oldPath ?? file.path;
    window.clearTimeout(this.timers.get(key));
    this.timers.delete(key);
    const exists = !!this.app.vault.getAbstractFileByPath(file.path);
    const watched = exists && file instanceof TFile && this.isWatched(file.path);
    const state = this.states.get(key);
    if (state) {
      this.states.delete(key);
      if (watched) this.states.set(file.path, state);
      void this.saveState();
    }
    if (watched) this.schedule(file.path);
    if (file instanceof TFolder) this.onFolderChange(file.path, oldPath);
    this.refresh();
  }

  /** Keeps suggestions pointing at renamed folders, and gets new ones for notes left with none that exist. */
  private onFolderChange(path: string, oldPath?: string): void {
    for (const [note, state] of this.states) {
      if (oldPath) renameFolder(state, oldPath, path);
      if (isOrphaned(state, this.folderExists)) this.schedule(note);
    }
    if (oldPath) void this.saveState();
  }

  private schedule(path: string, delayMs = this.settings.idleSeconds * 1000): void {
    window.clearTimeout(this.timers.get(path));
    this.timers.set(
      path,
      window.setTimeout(() => {
        this.timers.delete(path);
        void this.run(() => this.classify(path));
      }, delayMs),
    );
  }

  private async askAgain(path: string): Promise<void> {
    const state = this.states.get(path);
    if (!state || this.asking.has(path)) return;
    const seen = this.visible(state);
    this.asking.add(path);
    this.refresh();
    try {
      await this.run(() => this.classify(path, seen));
    } finally {
      this.asking.delete(path);
      this.refresh();
    }
  }

  /** `replacing` is set when the user asked for other suggestions than these; the note is then always classified. */
  private async classify(path: string, replacing?: Suggestion[]): Promise<void> {
    if (this.unloaded) return;
    const file = this.watchedFile(path);
    if (!file) return;
    const text = await this.app.vault.cachedRead(file);
    const prev = this.states.get(path);
    const known = prev && !isOrphaned(prev, this.folderExists) ? prev : undefined;
    if (!replacing && !needsClassification(text, known, this.settings.minWords)) return;
    const words = countWords(text);
    const rejected = [...activeRejections(prev, words), ...(replacing ?? [])];
    const startHash = hash(text);
    const index = this.getIndex();
    const parents = parentPaths(index.paths, this.settings.maxDepth);
    try {
      const out = await nodeSpawn(
        expandHome(this.settings.claudePath),
        buildArgs(this.settings.model, [...index.paths], parents),
        buildInput(index.text, file.basename, text, rejected.map(suggestionKey)),
        TIMEOUT_MS,
      );
      if (this.unloaded) return;
      const suggestions = parseOutput(out, index.paths, parents);
      const current = this.watchedFile(path);
      // An answer the user asked for is shown even if the note changed; the idle timer then checks it again.
      const applies = current && (replacing || resultApplies(startHash, await this.app.vault.cachedRead(current)));
      // Read the state now: the user may have rejected suggestions during the call.
      const state = this.states.get(path);
      if (state && replacing?.length) reject(state, replacing, words);
      if (applies) {
        const next = applyResult(state, startHash, words, suggestions, rejected);
        this.states.set(path, next);
        if (replacing && this.visible(next).length === 0) {
          new Notice("Root Note Sorter: no other suggestions for this note.");
        }
      }
      this.failed = false;
      await this.saveState();
    } catch (e) {
      this.failed = true;
      console.error("Root Note Sorter:", e);
      if (replacing) new Notice("Root Note Sorter: Claude did not answer. See the console.");
    }
    this.refresh();
  }

  private getIndex(): Index {
    if (this.index) return this.index;
    const folders = this.app.vault
      .getAllLoadedFiles()
      .filter((f): f is TFolder => f instanceof TFolder && !f.isRoot())
      .map((folder) => ({
        path: folder.path,
        noteTitles: folder.children
          .filter((c): c is TFile => c instanceof TFile && c.extension === "md")
          .sort((a, b) => b.stat.mtime - a.stat.mtime)
          .map((f) => f.basename),
      }));
    const destinations = buildDestinations(folders, indexOptions(this.settings));
    this.index = { text: renderIndex(destinations), paths: new Set(destinations.map((d) => d.path)) };
    return this.index;
  }

  private actions(path: string): Actions {
    return {
      onPick: async (s) => {
        const file = this.watchedFile(path);
        if (!file) return;
        const target = this.target(s);
        if (!target.exists && !(await this.createFolder(target.path))) return;
        if (!(await moveNote(this.app, file, target.path, this.settings.watchedFolder))) this.index = null;
      },
      onAskAgain: () => void this.askAgain(path),
      onRestore: async () => {
        const state = this.states.get(path);
        if (!state) return;
        restore(state);
        await this.saveState();
        this.refresh();
      },
      onDismiss: async () => {
        const file = this.watchedFile(path);
        const before = this.states.get(path);
        if (!file || !before) return;
        const seen = this.visible(before);
        const words = countWords(await this.app.vault.cachedRead(file));
        // A result may have replaced the state while the note was read.
        const state = this.states.get(path);
        if (!state) return;
        reject(state, seen, words);
        await this.saveState();
        this.refresh();
      },
    };
  }

  /** Folder a suggestion leads to; a new one is numbered after its parent's current subfolders. */
  private target(s: Suggestion): { path: string; exists: boolean } {
    if ("path" in s) return { path: s.path, exists: true };
    const parent = this.app.vault.getAbstractFileByPath(s.parent);
    const siblings = parent instanceof TFolder ? parent.children.filter((c) => c instanceof TFolder) : [];
    return targetPath(s, siblings.map((c) => c.name));
  }

  private async createFolder(path: string): Promise<boolean> {
    try {
      await this.app.vault.createFolder(path);
      return true;
    } catch (e) {
      console.error("Root Note Sorter:", e);
      new Notice(`Root Note Sorter: could not create "${path}".`);
      return false;
    }
  }

  private folderExists = (path: string): boolean => this.app.vault.getAbstractFileByPath(path) instanceof TFolder;

  private visible(state: NoteState): Suggestion[] {
    return visible(state, this.folderExists);
  }

  private shown(path: string, state: NoteState): Shown {
    return {
      suggestions: this.visible(state).map((suggestion) => {
        const { path, exists } = this.target(suggestion);
        const name = path.split("/").pop();
        return {
          label: exists ? `${name}` : `+ ${name}`,
          tooltip: [exists ? path : `New folder: ${path}`, suggestion.reason].filter(Boolean).join("\n"),
          suggestion,
        };
      }),
      canRestore: restorable(state, this.folderExists).length > 0,
      asking: this.asking.has(path),
    };
  }

  private refresh(): void {
    if (this.unloaded) return;
    const items = [...this.states]
      .map(([path, state]) => ({
        file: this.watchedFile(path),
        shown: this.shown(path, state),
        actions: this.actions(path),
        rejected: !!state.rejected?.length,
      }))
      .filter((x): x is typeof x & { file: TFile } => !!x.file && (!isHidden(x.shown) || x.rejected));
    const waiting = items.filter((x) => !isHidden(x.shown));
    this.statusEl.setText(this.failed ? "📥 ⚠" : `📥 ${waiting.length}`);
    this.statusEl.toggle(this.failed || items.length > 0);
    this.statusEl.title = this.failed ? "Root Note Sorter: the last Claude call failed. See the console." : "Notes to sort";

    const byPath = new Map(waiting.map((x) => [x.file.path, x]));
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      if (!(leaf.view instanceof MarkdownView)) continue;
      const item = byPath.get(leaf.view.file?.path ?? "");
      renderBar(leaf.view, item?.shown, item?.actions);
    }
    for (const leaf of this.app.workspace.getLeavesOfType(QUEUE_VIEW)) {
      if (leaf.view instanceof QueueView) leaf.view.setItems(items);
    }
  }

  private async openQueue(): Promise<void> {
    const { workspace } = this.app;
    const leaf = workspace.getLeavesOfType(QUEUE_VIEW)[0] ?? workspace.getRightLeaf(false);
    if (!leaf) return;
    await leaf.setViewState({ type: QUEUE_VIEW, active: true });
    await workspace.revealLeaf(leaf);
    this.refresh();
  }

  private statePath(): string {
    return normalizePath(`${this.manifest.dir}/state.json`);
  }

  private async loadState(): Promise<void> {
    const adapter = this.app.vault.adapter;
    if (!(await adapter.exists(this.statePath()))) return;
    try {
      this.states = new Map(Object.entries(JSON.parse(await adapter.read(this.statePath()))));
    } catch (e) {
      console.error("Root Note Sorter: ignoring an unreadable state.json", e);
    }
  }

  private async saveState(): Promise<void> {
    await this.app.vault.adapter.write(this.statePath(), JSON.stringify(Object.fromEntries(this.states)));
  }
}
