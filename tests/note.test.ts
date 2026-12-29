import { describe, expect, test } from "vitest";
import {
  activeRejections,
  applyResult,
  body,
  countWords,
  hash,
  isWatched,
  needsClassification,
  normalizeFolder,
  type NoteState,
  reject,
  restorable,
  restore,
  resultApplies,
  type Suggestion,
  suggestionKey,
  visible,
} from "../src/note";

const words = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`).join(" ");
const s = { path: "22 Car", reason: "r" };

describe("body", () => {
  test("drops a leading frontmatter block", () => {
    expect(body("---\nCreated at: x\n---\nhello")).toBe("hello");
  });
  test("keeps text without frontmatter", () => {
    expect(body("hello\n---\nworld")).toBe("hello\n---\nworld");
  });
});

describe("countWords", () => {
  test("counts words after frontmatter", () => {
    expect(countWords("---\nCreated at: x\n---\none two  three\nfour")).toBe(4);
  });
  test("is zero for frontmatter only", () => {
    expect(countWords("---\na: b\n---\n")).toBe(0);
  });
});

describe("hash", () => {
  test("ignores frontmatter changes", () => {
    expect(hash("---\na: 1\n---\nsame")).toBe(hash("---\na: 2\n---\nsame"));
  });
  test("changes with the body", () => {
    expect(hash("one")).not.toBe(hash("two"));
  });
});

describe("isWatched", () => {
  test("accepts a markdown note in the vault root", () => {
    expect(isWatched("Idea.md", "", [])).toBe(true);
  });
  test("skips ignored notes", () => {
    expect(isWatched("AGENTS.md", "", ["AGENTS.md"])).toBe(false);
  });
  test("skips notes in subfolders", () => {
    expect(isWatched("22 Car/Idea.md", "", [])).toBe(false);
  });
  test("accepts a note directly in a custom watched folder", () => {
    expect(isWatched("Inbox/Idea.md", "Inbox", [])).toBe(true);
    expect(isWatched("Inbox/Sub/Idea.md", "Inbox", [])).toBe(false);
  });
  test("skips non-markdown files", () => {
    expect(isWatched("Inbox/pic.png", "Inbox", [])).toBe(false);
  });
});

describe("needsClassification", () => {
  test("waits for the minimum word count", () => {
    expect(needsClassification(words(14), undefined, 15)).toBe(false);
    expect(needsClassification(words(15), undefined, 15)).toBe(true);
  });
  test("skips unchanged text", () => {
    const t = words(20);
    expect(needsClassification(t, { hash: hash(t), words: 20, suggestions: [] }, 15)).toBe(false);
  });
});

const alpha = { path: "41/41.11 Alpha", reason: "r" };
const beta = { path: "41/41.12 Beta", reason: "r" };
const gamma = { path: "41/41.14 Gamma", reason: "r" };
const newGamma = { parent: "41", name: "Gamma", reason: "r" };
const all = () => true;
const state = (suggestions: Suggestion[], words = 76): NoteState => ({ hash: "h", words, suggestions });

describe("suggestionKey", () => {
  test("is the path, or the parent and name of a new folder", () => {
    expect(suggestionKey(alpha)).toBe("41/41.11 Alpha");
    expect(suggestionKey(newGamma)).toBe('new folder "gamma" in 41');
  });
});

describe("visible", () => {
  test("shows a new suggestion after the others were rejected, without new words", () => {
    const first = state([alpha, beta]);
    reject(first, [alpha, beta]);
    expect(visible(applyResult(first, "h2", 76, [gamma, alpha]), all)).toEqual([gamma]);
  });
  test("is empty when everything was rejected or nothing was suggested", () => {
    const s = state([alpha]);
    reject(s, [alpha]);
    expect(visible(s, all)).toEqual([]);
    expect(visible(state([]), all)).toEqual([]);
  });
  test("leaves out folders and parents that no longer exist", () => {
    expect(visible(state([gamma, alpha]), (p) => p === alpha.path)).toEqual([alpha]);
    expect(visible(state([newGamma]), () => false)).toEqual([]);
    expect(visible(state([newGamma]), (p) => p === "41")).toEqual([newGamma]);
  });
  test("keeps a rejected new folder hidden when its name returns in another case", () => {
    const s = state([newGamma]);
    reject(s, [newGamma]);
    expect(visible(applyResult(s, "h2", 76, [{ ...newGamma, name: "gamma" }]), all)).toEqual([]);
  });
  test("shows notes hidden under the old word-count rule", () => {
    const legacy = { ...state([s]), dismissedAtWords: 76 };
    expect(visible(legacy, all)).toEqual([s]);
  });
});

describe("restore", () => {
  test("undoes a misclick", () => {
    const s = state([alpha, beta]);
    reject(s, [alpha, beta]);
    restore(s);
    expect(visible(s, all)).toEqual([alpha, beta]);
  });
  test("puts rejected suggestions after the newer ones", () => {
    const first = state([alpha, newGamma]);
    reject(first, [alpha, newGamma]);
    const second = applyResult(first, "h", 76, [beta, alpha]);
    restore(second);
    expect(visible(second, all)).toEqual([beta, alpha, newGamma]);
    expect(activeRejections(second, 76)).toEqual([]);
  });
});

describe("restorable", () => {
  test("lists rejected suggestions whose folder still exists", () => {
    const s = state([alpha, gamma]);
    expect(restorable(s, all)).toEqual([]);
    reject(s, [alpha, gamma]);
    expect(restorable(s, (p) => p === alpha.path)).toEqual([alpha]);
  });
});

describe("rejections", () => {
  test("are forgotten after 15 more words", () => {
    const s = state([alpha]);
    reject(s, [alpha]);
    expect(activeRejections(s, 90)).toEqual([alpha]);
    expect(activeRejections(s, 91)).toEqual([]);
    expect(visible(applyResult(s, "h2", 90, [alpha]), all)).toEqual([]);
    expect(visible(applyResult(s, "h2", 91, [alpha]), all)).toEqual([alpha]);
  });
  test("are not repeated", () => {
    const s = state([alpha]);
    reject(s, [alpha]);
    reject(s, [alpha, beta]);
    expect(activeRejections(s, 76)).toEqual([alpha, beta]);
  });
  test("count from the current length when the note grew since its last result", () => {
    const s = state([alpha], 20);
    reject(s, [alpha], 60);
    expect(visible(applyResult(s, "h2", 60, [alpha]), all)).toEqual([]);
  });
  test("drop the forgotten ones when new ones are added", () => {
    const s = state([alpha], 20);
    reject(s, [alpha]);
    reject(s, [beta], 60);
    expect(activeRejections(s, 60)).toEqual([beta]);
  });
  test("are empty for a note without state", () => {
    expect(activeRejections(undefined, 20)).toEqual([]);
  });
});

describe("resultApplies", () => {
  test("applies result only if path and hash still match", () => {
    expect(resultApplies(hash("same text"), "same text")).toBe(true);
    expect(resultApplies(hash("old text"), "new text")).toBe(false);
    expect(resultApplies(hash("same text"), undefined)).toBe(false);
  });
});

describe("normalizeFolder", () => {
  test("trims spaces and stray slashes", () => {
    expect(normalizeFolder(" Inbox/ ")).toBe("Inbox");
    expect(normalizeFolder("/a//b/")).toBe("a/b");
    expect(normalizeFolder("")).toBe("");
  });
});
