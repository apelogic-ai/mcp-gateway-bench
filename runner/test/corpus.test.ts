import { describe, expect, test } from "bun:test";
import { parseCorpus } from "../src/corpus";

describe("parseCorpus", () => {
  test("parses a tools/list case", () => {
    const yaml = `
- name: list-tools
  kind: tools/list
  expect:
    ok: true
    minTools: 1
`;
    const cases = parseCorpus(yaml);
    expect(cases).toHaveLength(1);
    expect(cases[0]).toEqual({
      name: "list-tools",
      kind: "tools/list",
      expect: { ok: true, minTools: 1 },
    });
  });

  test("parses a tools/call case with args", () => {
    const yaml = `
- name: count-tracks
  kind: tools/call
  tool: run_sql
  args:
    connection: chinook
    query: SELECT COUNT(*) AS n FROM Track
  expect:
    ok: true
    contains: "n"
`;
    const cases = parseCorpus(yaml);
    expect(cases).toHaveLength(1);
    const c = cases[0];
    if (!c || c.kind !== "tools/call") throw new Error("expected tools/call");
    expect(c.tool).toBe("run_sql");
    expect(c.args).toEqual({
      connection: "chinook",
      query: "SELECT COUNT(*) AS n FROM Track",
    });
    expect(c.expect.ok).toBe(true);
    expect(c.expect.contains).toBe("n");
  });

  test("rejects unknown kind", () => {
    const yaml = `
- name: bad
  kind: not/a/thing
  expect:
    ok: true
`;
    expect(() => parseCorpus(yaml)).toThrow();
  });

  test("rejects empty corpus", () => {
    expect(() => parseCorpus("")).toThrow();
    expect(() => parseCorpus("[]")).toThrow();
  });

  test("optional server tag on a tools/call case", () => {
    const yaml = `
- name: fake-noop
  kind: tools/call
  server: fake-mcp
  tool: noop
  expect: { ok: true }
`;
    const cases = parseCorpus(yaml);
    const c = cases[0];
    if (!c || c.kind !== "tools/call") throw new Error("expected tools/call");
    expect(c.server).toBe("fake-mcp");
  });

  test("server tag absent → server is undefined", () => {
    const yaml = `
- name: anon
  kind: tools/call
  tool: list_tables
  expect: { ok: true }
`;
    const cases = parseCorpus(yaml);
    const c = cases[0];
    if (!c || c.kind !== "tools/call") throw new Error("expected tools/call");
    expect(c.server).toBeUndefined();
  });

  test("rejects duplicate case names", () => {
    const yaml = `
- name: dup
  kind: tools/list
  expect: { ok: true }
- name: dup
  kind: tools/list
  expect: { ok: true }
`;
    expect(() => parseCorpus(yaml)).toThrow(/duplicate/i);
  });
});
