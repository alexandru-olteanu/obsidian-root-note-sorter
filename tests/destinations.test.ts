import { expect, test } from "vitest";
import { buildDestinations, indexOptions, renderIndex } from "../src/destinations";

const folders = [
  { path: "20-29 Assets", noteTitles: [] },
  { path: "20-29 Assets/22 Car", noteTitles: ["a", "b", "c", "d", "e", "f", "g", "h", "i"] },
  { path: "20-29 Assets/22 Car/attachments", noteTitles: [] },
  { path: "00-09 System/02 Templates", noteTitles: ["T"] },
  { path: "00-09 System/02 Templates/Sub", noteTitles: [] },
  { path: "90-99 Archive/91 Work/91.11 Acme/Projects/Deep", noteTitles: [] },
];
const options = {
  minDepth: 2,
  maxDepth: 3,
  excludedFolderNames: ["attachments"],
  excludedPaths: ["00-09 System/02 Templates"],
  titlesPerDestination: 8,
};

test("keeps folders within depth and outside exclusions", () => {
  expect(buildDestinations(folders, options).map((f) => f.path)).toEqual(["20-29 Assets/22 Car"]);
});

test("trims titles per destination", () => {
  expect(buildDestinations(folders, options)[0].noteTitles).toHaveLength(8);
});

test("does not exclude a sibling that only shares a name prefix", () => {
  const f = [{ path: "00-09 System/02 Templates old", noteTitles: [] }];
  expect(buildDestinations(f, options)).toHaveLength(1);
});

test("sorts destinations by path", () => {
  const f = [{ path: "b/x", noteTitles: [] }, { path: "a/y", noteTitles: [] }];
  expect(buildDestinations(f, { ...options, excludedPaths: [] }).map((x) => x.path)).toEqual(["a/y", "b/x"]);
});

test("renders one line per folder with its titles", () => {
  expect(renderIndex([{ path: "51 Books", noteTitles: ["X", "Y"] }, { path: "52 Coffee", noteTitles: [] }])).toBe(
    "51 Books — X; Y\n52 Coffee",
  );
});

test("never offers the watched folder or its subfolders as destinations", () => {
  const s = { watchedFolder: "Inbox", minDepth: 1, maxDepth: 3, excludedFolderNames: [], excludedPaths: ["X"], titlesPerDestination: 8 };
  expect(indexOptions(s).excludedPaths).toEqual(["X", "Inbox"]);
  expect(indexOptions({ ...s, watchedFolder: "" }).excludedPaths).toEqual(["X"]);
});
