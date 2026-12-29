import { beforeEach, expect, test, vi } from "vitest";
import RootNoteSorter from "../src/main";
import { FakeVault, notices } from "./obsidian";

const claude = vi.hoisted(() => ({ answer: async (_input: string): Promise<string> => "" }));
vi.mock("../src/claude", async (original) => ({
  ...(await original<typeof import("../src/claude")>()),
  nodeSpawn: (_cmd: string, _args: string[], input: string) => claude.answer(input),
}));

const words = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`).join(" ");
const output = (...paths: string[]) =>
  JSON.stringify({ structured_output: { suggestions: paths.map((path) => ({ path, reason: "" })) } });
const NOTE = "Note.md";
const Alpha = "41 Banking/41.11 Alpha";
const Beta = "41 Banking/41.12 Beta";

let vault: FakeVault;
// Private members are used on purpose: they are what Obsidian's events, timers and buttons call.
let plugin: any;

function setText(text: string) {
  (vault.getAbstractFileByPath(NOTE) as any).text = text;
}
const labels = () => plugin.shown(NOTE, plugin.states.get(NOTE)).suggestions.map((s: { label: string }) => s.label);

/** Starts a classification that waits; the returned function delivers Claude's answer. */
function pendingAnswer(start: () => Promise<unknown>) {
  let deliver!: (out: string) => void;
  claude.answer = () => new Promise((resolve) => (deliver = resolve));
  const done = start();
  return async (out: string) => {
    await vi.waitFor(() => expect(deliver).toBeDefined());
    deliver(out);
    await done;
  };
}

beforeEach(async () => {
  vi.stubGlobal("window", globalThis);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: false });
  notices.length = 0;
  vault = new FakeVault();
  for (const f of ["41 Banking", Alpha, Beta]) vault.folder(f);
  vault.note(NOTE, words(20));
  plugin = new (RootNoteSorter as any)({ vault, workspace: { getLeavesOfType: () => [] } });
  plugin.statusEl = { setText: () => {}, toggle: () => {} };
  claude.answer = async () => output(Alpha);
  await plugin.classify(NOTE);
  expect(labels()).toEqual(["41.11 Alpha"]);
  return () => vi.useRealTimers();
});

test("✕ still holds when the note grew by more than 15 words before the click", async () => {
  setText(words(40));
  await plugin.actions(NOTE).onDismiss();
  await plugin.classify(NOTE);
  expect(labels()).toEqual([]);
});

test("↶ during a call keeps the restored suggestions", async () => {
  await plugin.actions(NOTE).onDismiss();
  setText(words(21));
  const answer = pendingAnswer(() => plugin.classify(NOTE));
  await vi.waitFor(() => expect(plugin.states.get(NOTE).rejected).toHaveLength(1));
  await new Promise((r) => setImmediate(r));
  await plugin.actions(NOTE).onRestore();
  await answer(output(Beta));
  expect(labels()).toEqual(["41.12 Beta", "41.11 Alpha"]);
});

test("suggestions follow a renamed parent folder", () => {
  for (const [file, old] of vault.rename("41 Banking", "42 Banks")) plugin.onTreeChange(file, old);
  expect(labels()).toEqual(["41.11 Alpha"]);
  expect(plugin.states.get(NOTE).suggestions[0].path).toBe("42 Banks/41.11 Alpha");
});

test("a note whose suggested folders were all deleted is classified again", async () => {
  claude.answer = async () => output(Beta);
  const folder = vault.getAbstractFileByPath(Alpha)!;
  vault.files.delete(Alpha);
  plugin.onTreeChange(folder);
  await vi.advanceTimersByTimeAsync(60_000);
  await vi.waitFor(() => expect(labels()).toEqual(["41.12 Beta"]));
});

test("↻ shows its answer even if the note changed meanwhile", async () => {
  const answer = pendingAnswer(() => plugin.askAgain(NOTE));
  await new Promise((r) => setImmediate(r));
  setText(words(22));
  await answer(output(Beta));
  expect(labels()).toEqual(["41.12 Beta"]);
});
