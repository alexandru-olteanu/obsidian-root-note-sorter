import type { MarkdownView } from "obsidian";
import type { NoteState } from "./note";

export type Actions = { onMove: (dest: string) => void; onDismiss: () => void };

/** Renders the suggestion buttons and the dismiss button into `el`. Shared by the bar and the queue view. */
export function renderSuggestions(el: HTMLElement, state: NoteState, actions: Actions): void {
  for (const s of state.suggestions) {
    const button = el.createEl("button", { cls: "rns-suggestion", text: s.path.split("/").pop() });
    button.title = s.reason ? `${s.path}\n${s.reason}` : s.path;
    button.onclick = () => actions.onMove(s.path);
  }
  const dismiss = el.createEl("button", { cls: "rns-dismiss", text: "✕" });
  dismiss.title = "Hide these suggestions";
  dismiss.onclick = actions.onDismiss;
}

/** Shows the bar above the note when `state` is given, removes it otherwise. */
export function renderBar(view: MarkdownView, state: NoteState | undefined, actions: Actions): void {
  const host = view.contentEl;
  host.querySelector(":scope > .rns-bar")?.remove();
  host.toggleClass("rns-has-bar", !!state);
  if (!state) return;
  const bar = createDiv({ cls: "rns-bar" });
  bar.createSpan({ cls: "rns-label", text: "Move to:" });
  renderSuggestions(bar, state, actions);
  host.prepend(bar);
}
