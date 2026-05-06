import { afterAll, describe, expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { parseConfig } from "../src/config";
import { buildServer, type ServerHandle } from "../src/server";

// Each test boots its own server on a unique port so the suite can run
// parallel-safe and isolated.
let port = 19090;
const next = () => port++;

const handles: ServerHandle[] = [];
afterAll(async () => {
  for (const h of handles) await h.close().catch(() => {});
});

async function startFake(yaml: string): Promise<ServerHandle> {
  const cfg = parseConfig(yaml);
  const h = await buildServer(cfg);
  handles.push(h);
  return h;
}

async function connectClient(url: string, headers?: Record<string, string>) {
  const client = new Client(
    { name: "fake-mcp-it", version: "0.0.1" },
    { capabilities: {} },
  );
  const init: RequestInit | undefined = headers ? { headers } : undefined;
  await client.connect(
    new StreamableHTTPClientTransport(new URL(url), init ? { requestInit: init } : undefined),
  );
  return client;
}

describe("fake-mcp integration", () => {
  test("tools/list reflects synthesized + named tools", async () => {
    const p = next();
    const h = await startFake(`
listen: { port: ${p}, path: /mcp }
tools:
  - name: ping
  - pattern: "tool_{i}"
    count: 4
`);
    const client = await connectClient(h.url);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      ["ping", "tool_0", "tool_1", "tool_2", "tool_3"].sort(),
    );
    await client.close();
  });

  test("echo behavior round-trips args", async () => {
    const p = next();
    const h = await startFake(`
listen: { port: ${p}, path: /mcp }
tools:
  - name: ping
`);
    const client = await connectClient(h.url);
    const r = await client.callTool({ name: "ping", arguments: { hello: "world", n: 42 } });
    const text = (r.content as { type: string; text?: string }[])[0]?.text ?? "";
    const decoded = JSON.parse(text);
    expect(decoded).toEqual({ hello: "world", n: 42 });
    await client.close();
  });

  test("fail behavior surfaces as isError + error message in content", async () => {
    const p = next();
    const h = await startFake(`
listen: { port: ${p}, path: /mcp }
tools:
  - name: boom
    behavior: { kind: fail, rate: 1, code: -32603, message: "intentional" }
`);
    const client = await connectClient(h.url);
    const r = await client.callTool({ name: "boom", arguments: {} });
    // The SDK wraps thrown errors from tool handlers as { isError: true,
    // content: [{ type: "text", text: <message> }] } — that's tool-level
    // failure semantics in MCP. Distinct from a JSON-RPC protocol error.
    expect(r.isError).toBe(true);
    const text = (r.content as { type: string; text?: string }[])[0]?.text ?? "";
    expect(text).toMatch(/intentional/);
    await client.close();
  });

  test("fixed_text returns exactly N bytes", async () => {
    const p = next();
    const h = await startFake(`
listen: { port: ${p}, path: /mcp }
tools:
  - name: big
    behavior: { kind: fixed_text, bytes: 4096 }
`);
    const client = await connectClient(h.url);
    const r = await client.callTool({ name: "big", arguments: {} });
    const text = (r.content as { type: string; text?: string }[])[0]?.text ?? "";
    expect(new TextEncoder().encode(text).length).toBe(4096);
    await client.close();
  });

  test("fixed latency adds approximately the configured ms", async () => {
    const p = next();
    const h = await startFake(`
listen: { port: ${p}, path: /mcp }
tools:
  - name: slow
    latency: { kind: fixed, ms: 200 }
`);
    const client = await connectClient(h.url);
    const t0 = performance.now();
    await client.callTool({ name: "slow", arguments: {} });
    const dt = performance.now() - t0;
    expect(dt).toBeGreaterThanOrEqual(180);
    expect(dt).toBeLessThan(800);
    await client.close();
  });

  test("bearer auth: missing token rejected with 401", async () => {
    const p = next();
    await startFake(`
listen: { port: ${p}, path: /mcp }
auth: { kind: bearer, token: "secret" }
tools:
  - name: ping
`);
    // Use raw fetch to verify the HTTP-level rejection (the SDK would
    // throw a transport error, which is also valid but less precise).
    const res = await fetch(`http://127.0.0.1:${p}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json", "accept": "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", clientInfo: { name: "x", version: "0" }, capabilities: {} } }),
    });
    expect(res.status).toBe(401);
  });

  test("bearer auth: correct token accepted", async () => {
    const p = next();
    const h = await startFake(`
listen: { port: ${p}, path: /mcp }
auth: { kind: bearer, token: "secret" }
tools:
  - name: ping
`);
    const client = await connectClient(h.url, { Authorization: "Bearer secret" });
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toContain("ping");
    await client.close();
  });

  test("header auth: missing header rejected", async () => {
    const p = next();
    await startFake(`
listen: { port: ${p}, path: /mcp }
auth: { kind: header, header: x-fake-key, value: "k" }
tools:
  - name: ping
`);
    const res = await fetch(`http://127.0.0.1:${p}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json", "accept": "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", clientInfo: { name: "x", version: "0" }, capabilities: {} } }),
    });
    expect(res.status).toBe(401);
  });

  test("header auth: correct value accepted", async () => {
    const p = next();
    const h = await startFake(`
listen: { port: ${p}, path: /mcp }
auth: { kind: header, header: x-fake-key, value: "k" }
tools:
  - name: ping
`);
    const client = await connectClient(h.url, { "x-fake-key": "k" });
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toContain("ping");
    await client.close();
  });

  test("non-MCP path returns 404", async () => {
    const p = next();
    await startFake(`
listen: { port: ${p}, path: /mcp }
tools: []
`);
    const res = await fetch(`http://127.0.0.1:${p}/elsewhere`, { method: "GET" });
    expect(res.status).toBe(404);
  });
});
