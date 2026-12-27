import { type App, type Plugin, PluginSettingTab, Setting } from "obsidian";
import { normalizeFolder } from "./note";

export type Settings = {
  watchedFolder: string;
  claudePath: string;
  model: string;
  minWords: number;
  idleSeconds: number;
  titlesPerDestination: number;
  minDepth: number;
  maxDepth: number;
  excludedFolderNames: string[];
  excludedPaths: string[];
  ignoredNotes: string[];
};

export const DEFAULT_SETTINGS: Settings = {
  watchedFolder: "",
  claudePath: "~/.local/bin/claude",
  model: "haiku",
  minWords: 15,
  idleSeconds: 60,
  titlesPerDestination: 8,
  minDepth: 1,
  maxDepth: 3,
  excludedFolderNames: ["attachments"],
  excludedPaths: [],
  ignoredNotes: [],
};

type Host = Plugin & { settings: Settings; saveSettings(): Promise<void> };

type Field = { key: keyof Settings; name: string; desc: string; folder?: boolean };

const FIELDS: Field[] = [
  { key: "watchedFolder", name: "Watched folder", desc: "Notes directly in this folder get suggestions. Empty means the vault root.", folder: true },
  { key: "claudePath", name: "Claude Code path", desc: "Absolute path to the claude CLI. ~ is expanded." },
  { key: "model", name: "Model", desc: "Model passed to claude --model." },
  { key: "minWords", name: "Minimum words", desc: "Words a note needs, after frontmatter, before it gets suggestions." },
  { key: "idleSeconds", name: "Idle seconds", desc: "Seconds without edits before a note is classified." },
  { key: "titlesPerDestination", name: "Titles per folder", desc: "Note titles sent to Claude for each folder." },
  { key: "minDepth", name: "Minimum folder depth", desc: "1 allows top-level folders as destinations." },
  { key: "maxDepth", name: "Maximum folder depth", desc: "Deeper folders are not offered." },
  { key: "excludedFolderNames", name: "Excluded folder names", desc: "Comma-separated. Any folder with one of these names, and everything under it, is skipped." },
  { key: "excludedPaths", name: "Excluded folder paths", desc: "Comma-separated paths, skipped with their subfolders.", folder: true },
  { key: "ignoredNotes", name: "Ignored notes", desc: "Comma-separated note file names, e.g. README.md." },
];

export class SorterSettingTab extends PluginSettingTab {
  constructor(app: App, private host: Host) {
    super(app, host);
  }

  display(): void {
    this.containerEl.empty();
    const s = this.host.settings as Record<keyof Settings, unknown>;
    for (const f of FIELDS) {
      const value = s[f.key];
      new Setting(this.containerEl)
        .setName(f.name)
        .setDesc(f.desc)
        .addText((t) =>
          t.setValue(Array.isArray(value) ? value.join(", ") : String(value)).onChange(async (v) => {
            const clean = (x: string) => (f.folder ? normalizeFolder(x) : x.trim());
            s[f.key] = Array.isArray(value)
              ? v.split(",").map(clean).filter(Boolean)
              : typeof value === "number"
                ? Number(v) || (DEFAULT_SETTINGS[f.key] as number)
                : clean(v);
            await this.host.saveSettings();
          }),
        );
    }
  }
}
