import { describe, expect, test } from "vitest";
import { buildArgs, buildInput, expandHome, nodeSpawn, parseOutput, schema, serial } from "../src/claude";

const valid = new Set(["22 Car", "51 Books"]);
const cliOutput = (suggestions: unknown, newFolder?: unknown) =>
  JSON.stringify({ type: "result", is_error: false, structured_output: { suggestions, newFolder } });

describe("buildArgs", () => {
  test("passes the model and structured-output flags", () => {
    const args = buildArgs("haiku", ["22 Car"], []);
    expect(args).toContain("-p");
    expect(args.slice(args.indexOf("--model"), args.indexOf("--model") + 2)).toEqual(["--model", "haiku"]);
    expect(args.slice(args.indexOf("--tools"), args.indexOf("--tools") + 2)).toEqual(["--tools", ""]);
    expect(args[args.indexOf("--json-schema") + 1]).toBe(JSON.stringify(schema(["22 Car"], [])));
    expect(args).toContain("--strict-mcp-config");
    expect(args).toContain("--no-session-persistence");
    expect(args).not.toContain("--bare");
  });
});

describe("schema", () => {
  test("restricts suggestion paths to the given destinations", () => {
    const s = schema(["22 Car", "51 Books"], []);
    expect(s.properties.suggestions.items.properties.path.enum).toEqual(["22 Car", "51 Books"]);
    expect(s.properties.suggestions.maxItems).toBe(5);
  });
  test("offers an optional new folder under the allowed parents", () => {
    const s = schema(["p"], ["p"]);
    expect(s.properties.newFolder?.properties.parent.enum).toEqual(["p"]);
    expect(s.required).not.toContain("newFolder");
  });
  test("leaves the new folder out when no folder can be a parent", () => {
    expect(schema(["p"], []).properties).not.toHaveProperty("newFolder");
  });
});

describe("buildInput", () => {
  test("keeps diacritics and quotes and drops frontmatter", () => {
    const input = buildInput("22 Car", "„Alegere aspirator”", '---\na: b\n---\nțânțar "x"', []);
    expect(input).toContain("„Alegere aspirator”");
    expect(input).toContain('țânțar "x"');
    expect(input).toContain("22 Car");
    expect(input).not.toContain("a: b");
  });
  test("caps note text at 2000 words", () => {
    const text = Array.from({ length: 2500 }, (_, i) => `w${i}`).join(" ");
    const input = buildInput("", "T", text, []);
    expect(input).toContain("w1999");
    expect(input).not.toContain("w2000");
  });
  test("names what the user already rejected", () => {
    expect(buildInput("", "T", "x", ["22 Car"])).toContain("Already rejected, do not suggest again:\n22 Car");
    expect(buildInput("", "T", "x", [])).not.toContain("Already rejected");
  });
});

describe("parseOutput", () => {
  test("keeps known paths, drops unknown and duplicate ones", () => {
    const out = cliOutput([
      { path: "22 Car", reason: "r" },
      { path: "99 X", reason: "r" },
      { path: "22 Car", reason: "again" },
    ]);
    expect(parseOutput(out, valid, [])).toEqual([{ path: "22 Car", reason: "r" }]);
  });
  test("keeps at most five suggestions", () => {
    const paths = ["a", "b", "c", "d", "e", "f"];
    const out = cliOutput(paths.map((path) => ({ path, reason: "" })));
    expect(parseOutput(out, new Set(paths), [])).toHaveLength(5);
  });
  test("throws on non-JSON output", () => {
    expect(() => parseOutput("not json", valid, [])).toThrow();
  });
  test("throws when the CLI reports an error", () => {
    expect(() => parseOutput(JSON.stringify({ is_error: true, result: "Not logged in" }), valid, [])).toThrow(
      /Not logged in/,
    );
  });
  test("throws when structured output is missing", () => {
    expect(() => parseOutput(JSON.stringify({ is_error: false, result: "hi" }), valid, [])).toThrow();
  });
});

describe("parseOutput with a new folder", () => {
  const car = { path: "22 Car", reason: "r" };
  test("puts the new folder last, with a clean name", () => {
    const out = cliOutput([car], { parent: "51 Books", name: "51.12 Sci/Fi", reason: "n" });
    expect(parseOutput(out, valid, ["51 Books"])).toEqual([car, { parent: "51 Books", name: "Sci Fi", reason: "n" }]);
  });
  test("drops an unknown parent and an unusable name", () => {
    expect(parseOutput(cliOutput([car], { parent: "99 X", name: "A", reason: "" }), valid, ["51 Books"])).toEqual([car]);
    expect(parseOutput(cliOutput([car], { parent: "51 Books", name: "/", reason: "" }), valid, ["51 Books"])).toEqual([car]);
  });
  test("offers the existing folder when the new one already exists", () => {
    const existing = "51 Books/51.11 SF";
    const paths = new Set([...valid, existing]);
    const folder = { parent: "51 Books", name: "sf", reason: "n" };
    expect(parseOutput(cliOutput([car], folder), paths, ["51 Books"])).toEqual([car, { path: existing, reason: "n" }]);
    const listed = { path: existing, reason: "r" };
    expect(parseOutput(cliOutput([listed], folder), paths, ["51 Books"])).toEqual([listed]);
  });
});

describe("expandHome", () => {
  test("expands a leading tilde", () => {
    expect(expandHome("~/.local/bin/claude", "/Users/me")).toBe("/Users/me/.local/bin/claude");
    expect(expandHome("/usr/local/bin/claude", "/Users/me")).toBe("/usr/local/bin/claude");
  });
});

describe("serial", () => {
  test("serial queue runs one job at a time, in order, past failures", async () => {
    const run = serial();
    let active = 0;
    let maxActive = 0;
    const order: number[] = [];
    const job = (n: number, fail = false) => async () => {
      active++;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 5));
      order.push(n);
      active--;
      if (fail) throw new Error("boom");
      return n;
    };
    const results = await Promise.allSettled([run(job(1)), run(job(2, true)), run(job(3))]);
    expect(maxActive).toBe(1);
    expect(order).toEqual([1, 2, 3]);
    expect(results.map((r) => r.status)).toEqual(["fulfilled", "rejected", "fulfilled"]);
  });
});

describe("nodeSpawn", () => {
  test("sends input through stdin unchanged", async () => {
    const input = "„Alegere aspirator”\nțânțar \"x\"";
    expect(await nodeSpawn("/bin/cat", [], input, 5000)).toBe(input);
  });
  test("rejects without an uncaught EPIPE when the process exits before reading a large input", async () => {
    await expect(nodeSpawn("/bin/sh", ["-c", "exit 3"], "x".repeat(200_000), 5000)).rejects.toThrow(/exited with 3/);
  });
  test("rejects on timeout", async () => {
    await expect(nodeSpawn("/bin/sleep", ["5"], "", 50)).rejects.toThrow(/timed out/);
  });
});
