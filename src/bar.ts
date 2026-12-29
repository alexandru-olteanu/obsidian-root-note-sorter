import type { MarkdownView } from "obsidian";
import type { Suggestion } from "./note";

/** What the bar or a queue row shows for one note. */
export type Shown = {
  suggestions: { label: string; tooltip: string; suggestion: Suggestion }[];
  canRestore: boolean;
  asking: boolean;
};

export type Actions = {
  onPick: (s: Suggestion) => void;
  onAskAgain: () => void;
  onRestore: () => void;
  onDismiss: () => void;
};

/** Renders the suggestion buttons and the controls into `el`. Shared by the bar and the queue view. */
export function renderSuggestions(el: HTMLElement, shown: Shown, actions: Actions): void {
  if (shown.asking) {
    el.createSpan({ cls: "rns-label", text: "Asking Claude…" });
    return;
  }
  const button = (cls: string, text: string, tooltip: string, onClick: () => void) => {
    const b = el.createEl("button", { cls, text });
    b.title = tooltip;
    b.onclick = onClick;
  };
  for (const s of shown.suggestions) button("rns-suggestion", s.label, s.tooltip, () => actions.onPick(s.suggestion));
  button("rns-control", "↻", "Suggest other folders", actions.onAskAgain);
  if (shown.canRestore) button("rns-control", "↶", "Bring back rejected suggestions", actions.onRestore);
  if (shown.suggestions.length) button("rns-control", "✕", "Hide these suggestions", actions.onDismiss);
}

/** Shows the bar above the note when `shown` is given, removes it otherwise. */
export function renderBar(view: MarkdownView, shown?: Shown, actions?: Actions): void {
  const host = view.contentEl;
  host.querySelector(":scope > .rns-bar")?.remove();
  host.toggleClass("rns-has-bar", !!shown);
  if (!shown || !actions) return;
  const bar = createDiv({ cls: "rns-bar" });
  if (!shown.asking) bar.createSpan({ cls: "rns-label", text: "Move to:" });
  renderSuggestions(bar, shown, actions);
  host.prepend(bar);
}
