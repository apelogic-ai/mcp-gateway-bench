import type { Case } from "./corpus";
import type { CaseOutcome } from "./results";

export type MCPTool = { name: string; description?: string };
export type MCPContent = { type: string; text?: string };
export type MCPCallResult = { content: MCPContent[]; isError?: boolean };

export interface MCPClient {
  listTools(): Promise<{ tools: MCPTool[] }>;
  callTool(name: string, args: Record<string, unknown>): Promise<MCPCallResult>;
}

export type ExecuteOptions = {
  toolPrefix?: string;
  serverPrefixes?: Record<string, string>;
};

function resolvePrefix(c: Case, opts: ExecuteOptions): string {
  if (c.kind === "tools/call" && c.server && opts.serverPrefixes) {
    const p = opts.serverPrefixes[c.server];
    if (p !== undefined) return p;
  }
  return opts.toolPrefix ?? "";
}

export async function executeCase(
  c: Case,
  client: MCPClient,
  opts: ExecuteOptions = {},
): Promise<CaseOutcome> {
  const start = performance.now();
  const finish = (ok: boolean, error?: string): CaseOutcome => ({
    name: c.name,
    kind: c.kind,
    ok,
    latencyMs: Math.round(performance.now() - start),
    ...(error ? { error } : {}),
  });

  try {
    if (c.kind === "tools/list") {
      const { tools } = await client.listTools();
      if (!c.expect.ok) {
        return finish(false, "expected failure but listTools succeeded");
      }
      if (c.expect.minTools !== undefined && tools.length < c.expect.minTools) {
        return finish(false, `minTools=${c.expect.minTools} but got ${tools.length}`);
      }
      return finish(true);
    }

    const toolName = resolvePrefix(c, opts) + c.tool;
    const result = await client.callTool(toolName, c.args);
    if (result.isError) {
      const msg = result.content.map((p) => p.text ?? "").join("").trim() || "tool reported isError";
      return c.expect.ok ? finish(false, msg) : finish(true);
    }
    if (!c.expect.ok) {
      return finish(false, "expected failure but call succeeded");
    }
    if (c.expect.contains !== undefined) {
      const text = result.content.map((p) => p.text ?? "").join("");
      if (!text.includes(c.expect.contains)) {
        return finish(false, `contains "${c.expect.contains}" not found`);
      }
    }
    return finish(true);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!c.expect.ok) return finish(true);
    return finish(false, msg);
  }
}
