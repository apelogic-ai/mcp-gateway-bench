import { describe, expect, test } from "bun:test";
import { synthesizeTools } from "../src/synth";
import { parseConfig } from "../src/config";

const cfg = (yaml: string) => parseConfig(yaml);

describe("synthesizeTools", () => {
  test("named tool produces a single entry", () => {
    const tools = synthesizeTools(
      cfg(`
listen: { port: 8080, path: /mcp }
tools:
  - name: ping
`).tools,
    );
    expect(tools).toHaveLength(1);
    expect(tools[0]!.name).toBe("ping");
    expect(tools[0]!.behavior).toEqual({ kind: "echo" });
    expect(tools[0]!.latency).toEqual({ kind: "fixed", ms: 0 });
  });

  test("synth pattern expands {i} starting at 0", () => {
    const tools = synthesizeTools(
      cfg(`
listen: { port: 8080, path: /mcp }
tools:
  - pattern: "ro_tool_{i}"
    count: 3
`).tools,
    );
    expect(tools.map((t) => t.name)).toEqual(["ro_tool_0", "ro_tool_1", "ro_tool_2"]);
  });

  test("multiple tool blocks concatenate in order", () => {
    const tools = synthesizeTools(
      cfg(`
listen: { port: 8080, path: /mcp }
tools:
  - name: head
  - pattern: "mid_{i}"
    count: 2
  - name: tail
`).tools,
    );
    expect(tools.map((t) => t.name)).toEqual(["head", "mid_0", "mid_1", "tail"]);
  });

  test("synthesized tools share latency + behavior from the block", () => {
    const tools = synthesizeTools(
      cfg(`
listen: { port: 8080, path: /mcp }
tools:
  - pattern: "fail_{i}"
    count: 2
    latency: { kind: fixed, ms: 100 }
    behavior: { kind: fail, rate: 0.5 }
`).tools,
    );
    expect(tools).toHaveLength(2);
    for (const t of tools) {
      expect(t.latency).toEqual({ kind: "fixed", ms: 100 });
      expect(t.behavior).toMatchObject({ kind: "fail", rate: 0.5 });
    }
  });

  test("tool has a JSON-schema input shape", () => {
    const [tool] = synthesizeTools(
      cfg(`
listen: { port: 8080, path: /mcp }
tools:
  - name: ping
`).tools,
    );
    expect(tool!.inputSchema.type).toBe("object");
    expect(tool!.inputSchema.properties).toBeDefined();
  });

  test("rejects duplicate tool names across blocks", () => {
    expect(() =>
      synthesizeTools(
        cfg(`
listen: { port: 8080, path: /mcp }
tools:
  - name: dup_0
  - pattern: "dup_{i}"
    count: 1
`).tools,
      ),
    ).toThrow(/duplicate tool name/);
  });
});
