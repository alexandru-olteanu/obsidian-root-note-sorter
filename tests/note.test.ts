import { describe, expect, test } from "vitest";
import { body, countWords, hash, isVisible, isWatched, needsClassification, normalizeFolder, resultApplies } from "../src/note";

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

describe("isVisible", () => {
  test("hides dismissed suggestions until 15 more words", () => {
    expect(isVisible({ hash: "h", words: 29, suggestions: [s], dismissedAtWords: 15 })).toBe(false);
    expect(isVisible({ hash: "h", words: 30, suggestions: [s], dismissedAtWords: 15 })).toBe(true);
  });
  test("hides a note without suggestions", () => {
    expect(isVisible({ hash: "h", words: 30, suggestions: [] })).toBe(false);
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
