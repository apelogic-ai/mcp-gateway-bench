import { describe, expect, test } from "bun:test";
import { parseConfig } from "../src/config";

describe("parseConfig", () => {
  test("minimal config: empty tools", () => {
    const cfg = parseConfig(`
listen:
  port: 8080
  path: /mcp
tools: []
`);
    expect(cfg.listen).toEqual({ port: 8080, path: "/mcp" });
    expect(cfg.tools).toEqual([]);
    expect(cfg.auth).toBeUndefined();
  });

  test("named tool with default echo behavior", () => {
    const cfg = parseConfig(`
listen: { port: 8080, path: /mcp }
tools:
  - name: ping
`);
    expect(cfg.tools).toHaveLength(1);
    expect(cfg.tools[0]).toMatchObject({
      kind: "named",
      name: "ping",
      behavior: { kind: "echo" },
      latency: { kind: "fixed", ms: 0 },
    });
  });

  test("synthesized batch with pattern + count", () => {
    const cfg = parseConfig(`
listen: { port: 8080, path: /mcp }
tools:
  - pattern: "ro_tool_{i}"
    count: 50
    latency: { kind: lognormal, p50: 20, p95: 200 }
    behavior: { kind: echo }
`);
    expect(cfg.tools).toHaveLength(1);
    expect(cfg.tools[0]).toMatchObject({
      kind: "synth",
      pattern: "ro_tool_{i}",
      count: 50,
      latency: { kind: "lognormal", p50: 20, p95: 200 },
    });
  });

  test("fail behavior with rate + code", () => {
    const cfg = parseConfig(`
listen: { port: 8080, path: /mcp }
tools:
  - name: flaky
    behavior: { kind: fail, rate: 0.3, code: -32603, message: "boom" }
`);
    expect(cfg.tools[0]!.behavior).toEqual({
      kind: "fail",
      rate: 0.3,
      code: -32603,
      message: "boom",
    });
  });

  test("fixed_text behavior with bytes", () => {
    const cfg = parseConfig(`
listen: { port: 8080, path: /mcp }
tools:
  - name: big
    behavior: { kind: fixed_text, bytes: 1048576 }
`);
    expect(cfg.tools[0]!.behavior).toEqual({ kind: "fixed_text", bytes: 1048576 });
  });

  test("auth: bearer token", () => {
    const cfg = parseConfig(`
listen: { port: 8080, path: /mcp }
tools: []
auth:
  kind: bearer
  token: secret123
`);
    expect(cfg.auth).toEqual({ kind: "bearer", token: "secret123" });
  });

  test("auth: api-key header", () => {
    const cfg = parseConfig(`
listen: { port: 8080, path: /mcp }
tools: []
auth:
  kind: header
  header: x-fake-key
  value: bench-key
`);
    expect(cfg.auth).toEqual({ kind: "header", header: "x-fake-key", value: "bench-key" });
  });

  test("rejects unknown behavior kind", () => {
    expect(() =>
      parseConfig(`
listen: { port: 8080, path: /mcp }
tools:
  - name: x
    behavior: { kind: bogus }
`),
    ).toThrow();
  });

  test("rejects fail.rate outside 0..1", () => {
    expect(() =>
      parseConfig(`
listen: { port: 8080, path: /mcp }
tools:
  - name: x
    behavior: { kind: fail, rate: 2 }
`),
    ).toThrow();
  });

  test("rejects synth without pattern or count", () => {
    expect(() =>
      parseConfig(`
listen: { port: 8080, path: /mcp }
tools:
  - count: 5
`),
    ).toThrow();
  });

  test("rejects empty yaml", () => {
    expect(() => parseConfig("")).toThrow();
  });
});
