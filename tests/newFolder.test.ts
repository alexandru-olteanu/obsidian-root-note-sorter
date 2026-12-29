import { describe, expect, test } from "vitest";
import { cleanName, findExisting, numberedName, parentPaths, targetPath } from "../src/newFolder";

describe("cleanName", () => {
  test("drops a number and characters that folder names can't have", () => {
    expect(cleanName(' 41.14 Gamma / "Insurance": ')).toBe("Gamma Insurance");
  });
  test("keeps a leading year", () => {
    expect(cleanName("2026 Taxes")).toBe("2026 Taxes");
  });
  test("is empty when nothing usable is left", () => {
    expect(cleanName("../")).toBe("");
  });
});

describe("parentPaths", () => {
  test("keeps only folders that leave room for a subfolder", () => {
    expect(parentPaths(["A/41 Banking", "A/41 Banking/41.11 Alpha"], 3)).toEqual(["A/41 Banking"]);
  });
  test("skips folders whose subfolders are numbered 41, 42, …, where a new one would be a new category", () => {
    expect(parentPaths(["40-49 Finance", "40-49 Finance/41 Banking"], 3)).toEqual(["40-49 Finance/41 Banking"]);
  });
  test("keeps folders whose subfolders start with a year", () => {
    expect(parentPaths(["Taxes", "Taxes/2025 Return"], 2)).toEqual(["Taxes"]);
  });
});

describe("numberedName", () => {
  test("uses the highest sibling number plus one", () => {
    expect(numberedName("Gamma", ["41.11 Alpha", "41.13 Options", "attachments"])).toBe("41.14 Gamma");
    expect(numberedName("X", ["14.01 a", "14.21 b"])).toBe("14.22 X");
  });
  test("keeps the padding of the sibling numbers", () => {
    expect(numberedName("X", ["14.01 a"])).toBe("14.02 X");
  });
  test("is just the name when siblings have no numbers", () => {
    expect(numberedName("Grinders", ["attachments"])).toBe("Grinders");
  });
});

describe("targetPath", () => {
  const gamma = { parent: "A/41 Banking", name: "Gamma", reason: "" };
  test("is a new numbered folder in the parent", () => {
    expect(targetPath(gamma, ["41.11 Alpha"])).toEqual({ path: "A/41 Banking/41.12 Gamma", exists: false });
  });
  test("is the folder the user created in the meantime", () => {
    expect(targetPath(gamma, ["41.11 Alpha", "41.14 Gamma"])).toEqual({ path: "A/41 Banking/41.14 Gamma", exists: true });
  });
});

describe("findExisting", () => {
  const gamma = { parent: "A/41 Banking", name: "gamma", reason: "" };
  test("finds a numbered subfolder with the same name", () => {
    expect(findExisting(gamma, ["A/41 Banking/41.14 Gamma"])).toBe("A/41 Banking/41.14 Gamma");
  });
  test("finds a subfolder with a plain number", () => {
    expect(findExisting({ parent: "A", name: "Banking", reason: "" }, ["A/41 Banking"])).toBe("A/41 Banking");
  });
  test("finds a name that itself starts with a number", () => {
    expect(findExisting({ parent: "A", name: "3 Body Problem", reason: "" }, ["A/3 Body Problem"])).toBe("A/3 Body Problem");
  });
  test("ignores the same name under another parent", () => {
    expect(findExisting(gamma, ["A/42 Investing/42.11 Gamma"])).toBeUndefined();
  });
});
