import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { cleanName, findExisting } from "./newFolder";
import { body, type Existing, type Suggestion } from "./note";

const MAX_SUGGESTIONS = 5;
const MAX_NOTE_WORDS = 2000;
export const TIMEOUT_MS = 60_000;

/** Output schema; `enum` makes Claude pick paths exactly as listed. `parents` may get a new subfolder. */
export function schema(paths: string[], parents: string[]) {
  const newFolder = {
    type: "object",
    properties: { parent: { type: "string", enum: parents }, name: { type: "string" }, reason: { type: "string" } },
    required: ["parent", "name", "reason"],
  };
  return {
    type: "object",
    properties: {
      suggestions: {
        type: "array",
        maxItems: MAX_SUGGESTIONS,
        items: {
          type: "object",
          properties: { path: { type: "string", enum: paths }, reason: { type: "string" } },
          required: ["path", "reason"],
        },
      },
      ...(parents.length ? { newFolder } : {}),
    },
    required: ["suggestions"],
  };
}

export const SYSTEM_PROMPT =
  "You file notes into folders. From the folder list, pick the folders that best fit the note, best first, " +
  `at most ${MAX_SUGGESTIONS}. Return fewer, or none, when you are unsure. Copy each path exactly as listed. ` +
  "Give a short reason for each. " +
  "If no listed folder fits the note well, also propose one new folder: an existing parent and a short name, " +
  "without a number, in the style of the parent's other subfolders and broad enough for similar notes later. " +
  "Otherwise leave newFolder out.";

export function buildArgs(model: string, paths: string[], parents: string[]): string[] {
  return [
    "-p",
    "--model", model,
    "--tools", "",
    "--strict-mcp-config",
    "--setting-sources", "",
    "--disable-slash-commands",
    "--no-session-persistence",
    "--output-format", "json",
    "--json-schema", JSON.stringify(schema(paths, parents)),
    "--system-prompt", SYSTEM_PROMPT,
  ];
}

export function buildInput(index: string, title: string, text: string, rejected: string[]): string {
  const words = body(text).split(/\s+/).filter(Boolean).slice(0, MAX_NOTE_WORDS).join(" ");
  const avoid = rejected.length ? `Already rejected, do not suggest again:\n${rejected.join("\n")}\n\n` : "";
  return `Folders (path — some note titles):\n${index}\n\n${avoid}Note title: ${title}\n\nNote text:\n${words}`;
}

/** Existing folders first, then the new folder, if Claude proposed a usable one. */
export function parseOutput(stdout: string, validPaths: Set<string>, parents: string[]): Suggestion[] {
  const out = JSON.parse(stdout);
  if (out.is_error) throw new Error(`Claude Code error: ${out.result ?? "unknown"}`);
  const listed = out.structured_output?.suggestions;
  if (!Array.isArray(listed)) throw new Error("Claude Code returned no suggestions field");
  const seen = new Set<string>();
  const existing: Existing[] = [];
  for (const s of listed) {
    if (typeof s?.path !== "string" || !validPaths.has(s.path) || seen.has(s.path)) continue;
    seen.add(s.path);
    existing.push({ path: s.path, reason: text(s.reason) });
  }
  const result: Suggestion[] = existing.slice(0, MAX_SUGGESTIONS);
  const raw = out.structured_output.newFolder;
  const folder = { parent: text(raw?.parent), name: cleanName(text(raw?.name)), reason: text(raw?.reason) };
  if (!folder.name || !parents.includes(folder.parent)) return result;
  const path = findExisting(folder, validPaths);
  if (!path) return [...result, folder];
  return result.some((s) => "path" in s && s.path === path) ? result : [...result, { path, reason: folder.reason }];
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function expandHome(p: string, home = homedir()): string {
  return p.startsWith("~/") ? home + p.slice(1) : p;
}

export type Spawn = (cmd: string, args: string[], input: string, timeoutMs: number) => Promise<string>;

export const nodeSpawn: Spawn = (cmd, args, input, timeoutMs) =>
  new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`Claude Code timed out after ${timeoutMs} ms`));
    }, timeoutMs);
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(stdout);
      else reject(new Error(`Claude Code exited with ${code}: ${stderr.trim() || stdout.trim()}`));
    });
    child.stdin.on("error", () => {}); // e.g. EPIPE if the CLI exits early; "close" reports the failure
    child.stdin.end(input);
  });

/** Returns a runner that executes jobs one at a time, in call order. */
export function serial(): <T>(job: () => Promise<T>) => Promise<T> {
  let tail: Promise<unknown> = Promise.resolve();
  return (job) => {
    const result = tail.then(job);
    tail = result.catch(() => undefined);
    return result;
  };
}
