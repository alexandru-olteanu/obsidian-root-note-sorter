import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// The obsidian package has only types, so tests of main.ts use a small stand-in.
export default defineConfig({
  test: { alias: { obsidian: fileURLToPath(new URL("tests/obsidian.ts", import.meta.url)) } },
});
