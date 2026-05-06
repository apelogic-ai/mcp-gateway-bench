import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { MCPCallResult, MCPClient, MCPTool } from "./executor";

export type ConnectOptions = {
  url: string;
  token?: string;
  apiKeyHeader?: string;
  apiKey?: string;
};

export async function connect(opts: ConnectOptions): Promise<{
  client: MCPClient;
  close: () => Promise<void>;
}> {
  const headers: Record<string, string> = {};
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.apiKeyHeader && opts.apiKey) headers[opts.apiKeyHeader] = opts.apiKey;
  const requestInit: RequestInit | undefined =
    Object.keys(headers).length > 0 ? { headers } : undefined;

  const transport = new StreamableHTTPClientTransport(new URL(opts.url), {
    requestInit,
  });
  const sdk = new Client(
    { name: "mcp-gateway-bench", version: "0.0.1" },
    { capabilities: {} },
  );
  await sdk.connect(transport);

  const client: MCPClient = {
    async listTools() {
      const r = await sdk.listTools();
      return { tools: r.tools as MCPTool[] };
    },
    async callTool(name, args) {
      const r = await sdk.callTool({ name, arguments: args });
      return r as MCPCallResult;
    },
  };

  return {
    client,
    close: async () => {
      await sdk.close();
    },
  };
}
