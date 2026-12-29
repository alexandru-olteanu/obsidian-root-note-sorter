import { MarkdownView, normalizePath, Plugin, TAbstractFile, TFile, TFolder } from "obsidian";
import { renderBar, type Actions } from "./bar";
import { buildArgs, buildInput, expandHome, nodeSpawn, parseOutput, serial, TIMEOUT_MS } from "./claude";
import { buildDestinations, indexOptions, renderIndex } from "./destinations";
import { moveNote } from "./mover";
import { parentPaths } from "./newFolder";
import {
  activeRejections,
  applyResult,
  countWords,
  hash,
  isWatched,
  needsClassification,
  type NoteState,
  reject,
  resultApplies,
  type Suggestion,
  suggestionKey,
  visible,
} from "./note";
import { QUEUE_VIEW, QueueView } from "./queueView";
import { DEFAULT_SETTINGS, type Settings, SorterSettingTab } from "./settings";

type Index = { text: string; paths: Set<string> };
const NO_ACTIONS: Actions = { onMove: () => {}, onDismiss: () => {} };

export default class RootNoteSorter extends Plugin {
  settings: Settings = DEFAULT_SETTINGS;
  private states = new Map<string, NoteState>();
  private timers = new Map<string, number>();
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
      if (leaf.view instanceof MarkdownView) renderBar(leaf.view, undefined, NO_ACTIONS);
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
    this.refresh();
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

  private async classify(path: string): Promise<void> {
    if (this.unloaded) return;
    const file = this.watchedFile(path);
    if (!file) return;
    const text = await this.app.vault.cachedRead(file);
    if (!needsClassification(text, this.states.get(path), this.settings.minWords)) return;
    const words = countWords(text);
    const rejected = activeRejections(this.states.get(path), words).map(suggestionKey);
    const startHash = hash(text);
    const index = this.getIndex();
    const parents = parentPaths(index.paths, this.settings.maxDepth);
    try {
      const out = await nodeSpawn(
        expandHome(this.settings.claudePath),
        buildArgs(this.settings.model, [...index.paths], parents),
        buildInput(index.text, file.basename, text, rejected),
        TIMEOUT_MS,
      );
      if (this.unloaded) return;
      const suggestions = parseOutput(out, index.paths, parents);
      const current = this.watchedFile(path);
      if (!resultApplies(startHash, current ? await this.app.vault.cachedRead(current) : undefined)) return;
      // Read the state again: the user may have rejected suggestions during the call.
      this.states.set(path, applyResult(this.states.get(path), startHash, words, suggestions));
      this.failed = false;
      await this.saveState();
    } catch (e) {
      this.failed = true;
      console.error("Root Note Sorter:", e);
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
      onMove: async (dest) => {
        const file = this.watchedFile(path);
        if (file && !(await moveNote(this.app, file, dest, this.settings.watchedFolder))) this.index = null;
      },
      onDismiss: async () => {
        const state = this.states.get(path);
        if (!state) return;
        reject(state, this.visible(state));
        await this.saveState();
        this.refresh();
      },
    };
  }

  private visible(state: NoteState): Suggestion[] {
    return visible(state, (path) => this.app.vault.getAbstractFileByPath(path) instanceof TFolder);
  }

  private refresh(): void {
    if (this.unloaded) return;
    const shown = [...this.states]
      .map(([path, state]) => ({
        file: this.watchedFile(path),
        suggestions: this.visible(state).filter((s) => "path" in s),
      }))
      .filter((x): x is typeof x & { file: TFile } => !!x.file && x.suggestions.length > 0);
    this.statusEl.setText(this.failed ? "📥 ⚠" : `📥 ${shown.length}`);
    this.statusEl.toggle(this.failed || shown.length > 0);
    this.statusEl.title = this.failed ? "Root Note Sorter: the last Claude call failed. See the console." : "Notes to sort";

    const byPath = new Map(shown.map((x) => [x.file.path, x.suggestions]));
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      if (!(leaf.view instanceof MarkdownView)) continue;
      const path = leaf.view.file?.path ?? "";
      renderBar(leaf.view, byPath.get(path), this.actions(path));
    }
    const items = shown.map((x) => ({ ...x, actions: this.actions(x.file.path) }));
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
