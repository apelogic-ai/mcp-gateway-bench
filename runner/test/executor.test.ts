import { describe, expect, test } from "bun:test";
import { executeCase, type MCPClient } from "../src/executor";
import type { Case } from "../src/corpus";

const stub = (overrides: Partial<MCPClient> = {}): MCPClient => ({
  listTools: async () => ({ tools: [] }),
  callTool: async () => ({ content: [{ type: "text", text: "" }], isError: false }),
  ...overrides,
});

describe("executeCase tools/list", () => {
  test("passes when minTools satisfied", async () => {
    const c: Case = {
      name: "x",
      kind: "tools/list",
      expect: { ok: true, minTools: 2 },
    };
    const client = stub({
      listTools: async () => ({ tools: [{ name: "a" }, { name: "b" }, { name: "c" }] }),
    });
    const out = await executeCase(c, client);
    expect(out.ok).toBe(true);
    expect(out.kind).toBe("tools/list");
    expect(out.latencyMs).toBeGreaterThanOrEqual(0);
  });

  test("fails when minTools unsatisfied", async () => {
    const c: Case = {
      name: "x",
      kind: "tools/list",
      expect: { ok: true, minTools: 5 },
    };
    const client = stub({ listTools: async () => ({ tools: [{ name: "a" }] }) });
    const out = await executeCase(c, client);
    expect(out.ok).toBe(false);
    expect(out.error).toMatch(/minTools/);
  });

  test("expect.ok=false flips the meaning (we expect a failure)", async () => {
    const c: Case = { name: "x", kind: "tools/list", expect: { ok: false } };
    const client = stub({
      listTools: async () => {
        throw new Error("nope");
      },
    });
    const out = await executeCase(c, client);
    expect(out.ok).toBe(true);
  });
});

describe("executeCase tools/call", () => {
  test("passes when call succeeds and contains substring", async () => {
    const c: Case = {
      name: "x",
      kind: "tools/call",
      tool: "run_sql",
      args: {},
      expect: { ok: true, contains: "n" },
    };
    const client = stub({
      callTool: async () => ({
        content: [{ type: "text", text: '[{"n": 3503}]' }],
        isError: false,
      }),
    });
    const out = await executeCase(c, client);
    expect(out.ok).toBe(true);
  });

  test("fails when contains substring missing", async () => {
    const c: Case = {
      name: "x",
      kind: "tools/call",
      tool: "run_sql",
      args: {},
      expect: { ok: true, contains: "missing" },
    };
    const client = stub({
      callTool: async () => ({ content: [{ type: "text", text: "hello" }], isError: false }),
    });
    const out = await executeCase(c, client);
    expect(out.ok).toBe(false);
    expect(out.error).toMatch(/contains/);
  });

  test("fails when tool returns isError=true and we expected ok", async () => {
    const c: Case = {
      name: "x",
      kind: "tools/call",
      tool: "run_sql",
      args: {},
      expect: { ok: true },
    };
    const client = stub({
      callTool: async () => ({ content: [{ type: "text", text: "boom" }], isError: true }),
    });
    const out = await executeCase(c, client);
    expect(out.ok).toBe(false);
    expect(out.error).toContain("boom");
  });

  test("expect.ok=false passes when call throws (e.g., RBAC denial)", async () => {
    const c: Case = {
      name: "x",
      kind: "tools/call",
      tool: "drop_table",
      args: {},
      expect: { ok: false },
    };
    const client = stub({
      callTool: async () => {
        throw new Error("forbidden");
      },
    });
    const out = await executeCase(c, client);
    expect(out.ok).toBe(true);
  });

  test("toolPrefix is prepended to the tool name on call", async () => {
    const c: Case = {
      name: "x",
      kind: "tools/call",
      tool: "list_tables",
      args: { connection: "playground" },
      expect: { ok: true },
    };
    const seen: string[] = [];
    const client = stub({
      callTool: async (name) => {
        seen.push(name);
        return { content: [{ type: "text", text: "" }], isError: false };
      },
    });
    const out = await executeCase(c, client, { toolPrefix: "db-mcp__" });
    expect(out.ok).toBe(true);
    expect(seen).toEqual(["db-mcp__list_tables"]);
  });

  test("server tag + serverPrefixes resolves the per-call prefix", async () => {
    const c: Case = {
      name: "x",
      kind: "tools/call",
      server: "fake-mcp",
      tool: "noop",
      args: {},
      expect: { ok: true },
    };
    const seen: string[] = [];
    const client = stub({
      callTool: async (name) => {
        seen.push(name);
        return { content: [{ type: "text", text: "" }], isError: false };
      },
    });
    const out = await executeCase(c, client, {
      serverPrefixes: { "db-mcp": "db-mcp__", "fake-mcp": "fake-mcp__" },
    });
    expect(out.ok).toBe(true);
    expect(seen).toEqual(["fake-mcp__noop"]);
  });

  test("serverPrefixes preferred over global toolPrefix when server tagged", async () => {
    const c: Case = {
      name: "x",
      kind: "tools/call",
      server: "fake-mcp",
      tool: "noop",
      args: {},
      expect: { ok: true },
    };
    const seen: string[] = [];
    const client = stub({
      callTool: async (name) => {
        seen.push(name);
        return { content: [{ type: "text", text: "" }], isError: false };
      },
    });
    const out = await executeCase(c, client, {
      toolPrefix: "global_",
      serverPrefixes: { "fake-mcp": "fake-mcp__" },
    });
    expect(out.ok).toBe(true);
    expect(seen).toEqual(["fake-mcp__noop"]);
  });

  test("global toolPrefix used when case has no server tag", async () => {
    const c: Case = {
      name: "x",
      kind: "tools/call",
      tool: "list_tables",
      args: {},
      expect: { ok: true },
    };
    const seen: string[] = [];
    const client = stub({
      callTool: async (name) => {
        seen.push(name);
        return { content: [{ type: "text", text: "" }], isError: false };
      },
    });
    const out = await executeCase(c, client, {
      toolPrefix: "db-mcp__",
      serverPrefixes: { "fake-mcp": "fake-mcp__" },
    });
    expect(out.ok).toBe(true);
    expect(seen).toEqual(["db-mcp__list_tables"]);
  });

  test("captures error when transport throws and we expected ok", async () => {
    const c: Case = {
      name: "x",
      kind: "tools/call",
      tool: "run_sql",
      args: {},
      expect: { ok: true },
    };
    const client = stub({
      callTool: async () => {
        throw new Error("network");
      },
    });
    const out = await executeCase(c, client);
    expect(out.ok).toBe(false);
    expect(out.error).toContain("network");
  });
});
