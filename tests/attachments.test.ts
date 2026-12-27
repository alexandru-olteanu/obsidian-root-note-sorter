import { expect, test } from "vitest";
import { exclusiveAttachments } from "../src/attachments";

const refs: Record<string, number> = {
  "attachments/a.png": 1,
  "attachments/shared.png": 2,
  "22 Car/attachments/b.png": 1,
  "Other note.md": 1,
  "Inbox/attachments/c.png": 1,
};
const refCount = (p: string) => refs[p] ?? 0;

test("keeps only attachments used by this note alone in the root attachments folder", () => {
  const embeds = ["attachments/a.png", "attachments/shared.png", "22 Car/attachments/b.png", "Other note.md"];
  expect(exclusiveAttachments(embeds, refCount, "")).toEqual(["attachments/a.png"]);
});

test("uses the attachments folder of a custom watched folder", () => {
  expect(exclusiveAttachments(["Inbox/attachments/c.png", "attachments/a.png"], refCount, "Inbox")).toEqual([
    "Inbox/attachments/c.png",
  ]);
});

test("ignores the same attachment embedded twice", () => {
  expect(exclusiveAttachments(["attachments/a.png", "attachments/a.png"], refCount, "")).toEqual([
    "attachments/a.png",
  ]);
});
