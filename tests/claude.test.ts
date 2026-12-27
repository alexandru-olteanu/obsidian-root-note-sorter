import { describe, expect, test } from "vitest";
import { buildArgs, buildInput, expandHome, nodeSpawn, parseOutput, schema, serial } from "../src/claude";

const valid = new Set(["22 Car", "51 Books"]);
const cliOutput = (suggestions: unknown) =>
  JSON.stringify({ type: "result", is_error: false, structured_output: { suggestions } });

describe("buildArgs", () => {
  test("passes the model and structured-output flags", () => {
    const args = buildArgs("haiku", ["22 Car"]);
    expect(args).toContain("-p");
    expect(args.slice(args.indexOf("--model"), args.indexOf("--model") + 2)).toEqual(["--model", "haiku"]);
    expect(args.slice(args.indexOf("--tools"), args.indexOf("--tools") + 2)).toEqual(["--tools", ""]);
    expect(args[args.indexOf("--json-schema") + 1]).toBe(JSON.stringify(schema(["22 Car"])));
    expect(args).toContain("--strict-mcp-config");
    expect(args).toContain("--no-session-persistence");
    expect(args).not.toContain("--bare");
  });
});

describe("schema", () => {
  test("restricts suggestion paths to the given destinations", () => {
    const s = schema(["22 Car", "51 Books"]);
    expect(s.properties.suggestions.items.properties.path.enum).toEqual(["22 Car", "51 Books"]);
    expect(s.properties.suggestions.maxItems).toBe(5);
  });
});

describe("buildInput", () => {
  test("keeps diacritics and quotes and drops frontmatter", () => {
    const input = buildInput("22 Car", "„Alegere aspirator”", '---\na: b\n---\nțânțar "x"');
    expect(input).toContain("„Alegere aspirator”");
    expect(input).toContain('țânțar "x"');
    expect(input).toContain("22 Car");
    expect(input).not.toContain("a: b");
  });
  test("caps note text at 2000 words", () => {
    const text = Array.from({ length: 2500 }, (_, i) => `w${i}`).join(" ");
    const input = buildInput("", "T", text);
    expect(input).toContain("w1999");
    expect(input).not.toContain("w2000");
  });
});

describe("parseOutput", () => {
  test("keeps known paths, drops unknown and duplicate ones", () => {
    const out = cliOutput([
      { path: "22 Car", reason: "r" },
      { path: "99 X", reason: "r" },
      { path: "22 Car", reason: "again" },
    ]);
    expect(parseOutput(out, valid)).toEqual([{ path: "22 Car", reason: "r" }]);
  });
  test("keeps at most five suggestions", () => {
    const paths = ["a", "b", "c", "d", "e", "f"];
    const out = cliOutput(paths.map((path) => ({ path, reason: "" })));
    expect(parseOutput(out, new Set(paths))).toHaveLength(5);
  });
  test("throws on non-JSON output", () => {
    expect(() => parseOutput("not json", valid)).toThrow();
  });
  test("throws when the CLI reports an error", () => {
    expect(() => parseOutput(JSON.stringify({ is_error: true, result: "Not logged in" }), valid)).toThrow(
      /Not logged in/,
    );
  });
  test("throws when structured output is missing", () => {
    expect(() => parseOutput(JSON.stringify({ is_error: false, result: "hi" }), valid)).toThrow();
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
