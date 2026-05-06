import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import type { AuthConfig, Config } from "./config";
import { applyBehavior, sampleLatencyMs } from "./behavior";
import { synthesizeTools, type Tool } from "./synth";

export type ServerHandle = {
  url: string;
  close: () => Promise<void>;
};

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function checkAuth(req: IncomingMessage, auth: AuthConfig | undefined): boolean {
  if (!auth) return true;
  if (auth.kind === "bearer") {
    const v = req.headers["authorization"];
    return typeof v === "string" && v === `Bearer ${auth.token}`;
  }
  // header
  const v = req.headers[auth.header.toLowerCase()];
  return typeof v === "string" && v === auth.value;
}

function registerTool(server: McpServer, tool: Tool): void {
  // Passthrough object schema: the SDK's validateToolInput drops unknown
  // properties on a strict empty object. Passthrough preserves whatever the
  // client sent so the echo behavior actually echoes args.
  server.registerTool(
    tool.name,
    { description: tool.description, inputSchema: z.object({}).passthrough() },
    async (args) => {
      const ms = sampleLatencyMs(tool.latency, Math.random);
      if (ms > 0) await sleep(ms);
      const r = applyBehavior(tool.behavior, (args ?? {}) as Record<string, unknown>, Math.random);
      if (r.kind === "error") {
        const err = new Error(r.error.message) as Error & { code?: number };
        err.code = r.error.code;
        throw err;
      }
      return { content: [{ type: "text", text: r.text }] };
    },
  );
}

export async function buildServer(config: Config): Promise<ServerHandle> {
  const tools = synthesizeTools(config.tools);
  const mcp = new McpServer(
    { name: "mcp-gateway-bench-fake", version: "0.0.1" },
    { capabilities: { tools: { listChanged: false } } },
  );
  for (const t of tools) registerTool(mcp, t);

  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: () => randomUUID(),
  });
  await mcp.connect(transport);

  const httpServer = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    // Only the configured MCP path is served; everything else 404s.
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname !== config.listen.path) {
      res.statusCode = 404;
      res.end("not found");
      return;
    }
    if (!checkAuth(req, config.auth)) {
      res.statusCode = 401;
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ error: "unauthorized" }));
      return;
    }
    // Buffer the body for POSTs.
    let body: unknown = undefined;
    if (req.method === "POST") {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const raw = Buffer.concat(chunks).toString("utf8");
      try {
        body = raw ? JSON.parse(raw) : undefined;
      } catch {
        res.statusCode = 400;
        res.end("bad json");
        return;
      }
    }
    await transport.handleRequest(req, res, body);
  });

  await new Promise<void>((resolve) => httpServer.listen(config.listen.port, resolve));
  const url = `http://127.0.0.1:${config.listen.port}${config.listen.path}`;

  return {
    url,
    close: async () => {
      await new Promise<void>((resolve, reject) =>
        httpServer.close((err) => (err ? reject(err) : resolve())),
      );
      await transport.close();
    },
  };
}
