import type { Behavior, Latency, ToolConfig } from "./config";

export type Tool = {
  name: string;
  description: string;
  inputSchema: { type: "object"; properties: Record<string, unknown>; required: string[] };
  latency: Latency;
  behavior: Behavior;
};

const defaultSchema = {
  type: "object" as const,
  properties: { input: { type: "string" } },
  required: [] as string[],
};

export function synthesizeTools(blocks: ToolConfig[]): Tool[] {
  const out: Tool[] = [];
  const seen = new Set<string>();

  const push = (t: Tool) => {
    if (seen.has(t.name)) throw new Error(`duplicate tool name: ${t.name}`);
    seen.add(t.name);
    out.push(t);
  };

  for (const block of blocks) {
    if (block.kind === "named") {
      push({
        name: block.name,
        description: block.description ?? `fake tool ${block.name}`,
        inputSchema: defaultSchema,
        latency: block.latency,
        behavior: block.behavior,
      });
    } else {
      const desc = block.description ?? `synthesized fake tool from ${block.pattern}`;
      for (let i = 0; i < block.count; i++) {
        const name = block.pattern.replaceAll("{i}", String(i));
        push({
          name,
          description: desc,
          inputSchema: defaultSchema,
          latency: block.latency,
          behavior: block.behavior,
        });
      }
    }
  }

  return out;
}
