import { spawn } from "node:child_process";
import { homedir } from "node:os";
import { body, type Suggestion } from "./note";

const MAX_SUGGESTIONS = 5;
const MAX_NOTE_WORDS = 2000;
export const TIMEOUT_MS = 60_000;

/** Output schema; `enum` makes Claude pick paths exactly as listed. */
export function schema(paths: string[]) {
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
    },
    required: ["suggestions"],
  };
}

export const SYSTEM_PROMPT =
  "You file notes into folders. From the folder list, pick the folders that best fit the note, best first, " +
  `at most ${MAX_SUGGESTIONS}. Return fewer, or none, when you are unsure. Copy each path exactly as listed. ` +
  "Give a short reason for each.";

export function buildArgs(model: string, paths: string[]): string[] {
  return [
    "-p",
    "--model", model,
    "--tools", "",
    "--strict-mcp-config",
    "--setting-sources", "",
    "--disable-slash-commands",
    "--no-session-persistence",
    "--output-format", "json",
    "--json-schema", JSON.stringify(schema(paths)),
    "--system-prompt", SYSTEM_PROMPT,
  ];
}

export function buildInput(index: string, title: string, text: string): string {
  const words = body(text).split(/\s+/).filter(Boolean).slice(0, MAX_NOTE_WORDS).join(" ");
  return `Folders (path — some note titles):\n${index}\n\nNote title: ${title}\n\nNote text:\n${words}`;
}

export function parseOutput(stdout: string, validPaths: Set<string>): Suggestion[] {
  const out = JSON.parse(stdout);
  if (out.is_error) throw new Error(`Claude Code error: ${out.result ?? "unknown"}`);
  const raw = out.structured_output?.suggestions;
  if (!Array.isArray(raw)) throw new Error("Claude Code returned no suggestions field");
  const seen = new Set<string>();
  const result: Suggestion[] = [];
  for (const s of raw) {
    if (typeof s?.path !== "string" || !validPaths.has(s.path) || seen.has(s.path)) continue;
    seen.add(s.path);
    result.push({ path: s.path, reason: typeof s.reason === "string" ? s.reason : "" });
  }
  return result.slice(0, MAX_SUGGESTIONS);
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
