# Root Note Sorter

An Obsidian plugin that keeps your vault root tidy. When a note in the root (or in a folder you choose) has some content, the plugin asks Claude, through the Claude Code CLI, which of your folders fit it best. It then shows up to five suggestions. One click moves the note there, together with the attachments that only it uses.

- A bar above the open note shows the suggestions.
- A status bar counter (`📥 N`) opens a side panel listing every note waiting to be sorted.
- Nothing moves without your click, and ✕ hides a note's suggestions until you add more text.

## Requirements

- Obsidian on desktop. The plugin does nothing on mobile.
- [Claude Code](https://docs.claude.com/en/docs/claude-code) installed and logged in. Check this by running `claude -p "hi"` in a terminal.
- The path to `claude` set in the plugin settings, if it isn't `~/.local/bin/claude`. Run `which claude` to find it. Obsidian started from the Dock doesn't see your shell's `PATH`. If you installed Claude Code with npm, `node` must also be reachable, so the native installer is the simpler choice.

## Privacy and cost

For each note that qualifies, the plugin sends Claude the note's title, its text (up to 2,000 words, without frontmatter), and a list of your folder paths with a few note titles each. It sends them through your own Claude Code account, so Anthropic's terms for that account apply.

Calls use a small model (`haiku` by default) and count against your Claude subscription or API credit. Each pause in editing a root note can trigger one call. The cost per call grows with the number of folders sent. With about 80 folders, one call costs roughly $0.002 at API prices.

## How it decides when to ask

A note gets suggestions when all of these are true:

- It sits directly in the watched folder.
- It has at least 15 words after the frontmatter. You can change this in settings.
- You have not edited it for 60 seconds. You can change this in settings.

Notes are checked again after later edits, on startup (so notes written on your phone are picked up too), and when you change the settings. Claude is called for one note at a time.

## Attachments

When a note moves, the plugin also moves the files it embeds, but only files that meet both of these conditions:

- They sit in the `attachments` subfolder of the watched folder (`attachments/` for the vault root).
- No other note links to them.

They go to `<destination>/attachments/`. That matches Obsidian's "In subfolder under current folder" attachment setting with the subfolder named `attachments`. With other attachment settings, files stay where they are, and Obsidian keeps the links working.

## Settings

| Setting | Default | Meaning |
|---|---|---|
| Watched folder | vault root | Notes directly in this folder get suggestions |
| Claude Code path | `~/.local/bin/claude` | Where the `claude` CLI lives |
| Model | `haiku` | Passed to `claude --model` |
| Minimum words | 15 | Words needed before a note is classified |
| Idle seconds | 60 | Pause after the last edit |
| Titles per folder | 8 | Note titles sent with each folder |
| Minimum / maximum folder depth | 1 / 3 | Which folder levels can be destinations |
| Excluded folder names | `attachments` | Skipped wherever they appear |
| Excluded folder paths | none | Skipped with their subfolders |
| Ignored notes | none | Root notes to leave alone, e.g. `README.md` |

If a call fails (for example, Claude Code is missing or logged out), the status bar shows `📥 ⚠` and the details go to the developer console. You won't see any popups.

## Install manually

```bash
npm install
npm run build
npm run deploy -- "/path/to/your/vault"
```

Then enable **Root Note Sorter** under Settings → Community plugins.

## Development

```bash
npm test        # unit tests (vitest)
npm run dev     # rebuild on change
```

The logic lives in small modules that don't depend on Obsidian (`src/note.ts`, `src/destinations.ts`, `src/claude.ts`, `src/attachments.ts`) and is unit-tested. `src/main.ts` wires that logic to Obsidian.

## License

MIT. This is an independent project, not affiliated with or endorsed by Anthropic or Obsidian.
