import { ItemView, type TFile, type WorkspaceLeaf } from "obsidian";
import { type Actions, renderSuggestions } from "./bar";
import type { Existing } from "./note";

export const QUEUE_VIEW = "root-note-sorter-queue";

export type QueueItem = { file: TFile; suggestions: Existing[]; actions: Actions };

export class QueueView extends ItemView {
  private items: QueueItem[] = [];

  constructor(leaf: WorkspaceLeaf, private openFile: (file: TFile) => void) {
    super(leaf);
  }

  getViewType(): string {
    return QUEUE_VIEW;
  }

  getDisplayText(): string {
    return "Notes to sort";
  }

  getIcon(): string {
    return "inbox";
  }

  async onOpen(): Promise<void> {
    this.render();
  }

  setItems(items: QueueItem[]): void {
    this.items = items;
    this.render();
  }

  private render(): void {
    const el = this.contentEl;
    el.empty();
    if (this.items.length === 0) {
      el.createDiv({ cls: "rns-empty", text: "No notes to sort." });
      return;
    }
    for (const item of this.items) {
      const row = el.createDiv({ cls: "rns-row" });
      const title = row.createEl("a", { cls: "rns-title", text: item.file.basename });
      title.onclick = () => this.openFile(item.file);
      renderSuggestions(row.createDiv({ cls: "rns-buttons" }), item.suggestions, item.actions);
    }
  }
}
