import type { MarkdownView } from "obsidian";
import type { Existing } from "./note";

export type Actions = { onMove: (dest: string) => void; onDismiss: () => void };

/** Renders the suggestion buttons and the dismiss button into `el`. Shared by the bar and the queue view. */
export function renderSuggestions(el: HTMLElement, suggestions: Existing[], actions: Actions): void {
  for (const s of suggestions) {
    const button = el.createEl("button", { cls: "rns-suggestion", text: s.path.split("/").pop() });
    button.title = s.reason ? `${s.path}\n${s.reason}` : s.path;
    button.onclick = () => actions.onMove(s.path);
  }
  const dismiss = el.createEl("button", { cls: "rns-dismiss", text: "✕" });
  dismiss.title = "Hide these suggestions";
  dismiss.onclick = actions.onDismiss;
}

/** Shows the bar above the note when `suggestions` is given, removes it otherwise. */
export function renderBar(view: MarkdownView, suggestions: Existing[] | undefined, actions: Actions): void {
  const host = view.contentEl;
  host.querySelector(":scope > .rns-bar")?.remove();
  host.toggleClass("rns-has-bar", !!suggestions);
  if (!suggestions) return;
  const bar = createDiv({ cls: "rns-bar" });
  bar.createSpan({ cls: "rns-label", text: "Move to:" });
  renderSuggestions(bar, suggestions, actions);
  host.prepend(bar);
}
