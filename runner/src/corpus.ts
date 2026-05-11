import { parse as parseYaml } from "yaml";
import { z } from "zod";

const expectSchema = z
  .object({
    ok: z.boolean(),
    minTools: z.number().int().nonnegative().optional(),
    contains: z.string().optional(),
  })
  .strict();

const toolsListCase = z
  .object({
    name: z.string().min(1),
    kind: z.literal("tools/list"),
    expect: expectSchema,
  })
  .strict();

const toolsCallCase = z
  .object({
    name: z.string().min(1),
    kind: z.literal("tools/call"),
    server: z.string().min(1).optional(),
    tool: z.string().min(1),
    args: z.record(z.unknown()).default({}),
    expect: expectSchema,
  })
  .strict();

const caseSchema = z.discriminatedUnion("kind", [toolsListCase, toolsCallCase]);
const corpusSchema = z.array(caseSchema).min(1);

export type Case = z.infer<typeof caseSchema>;
export type ToolsListCase = z.infer<typeof toolsListCase>;
export type ToolsCallCase = z.infer<typeof toolsCallCase>;

export function parseCorpus(yaml: string): Case[] {
  const trimmed = yaml.trim();
  if (trimmed === "") throw new Error("empty corpus");
  const raw = parseYaml(trimmed);
  const cases = corpusSchema.parse(raw);

  const seen = new Set<string>();
  for (const c of cases) {
    if (seen.has(c.name)) throw new Error(`duplicate case name: ${c.name}`);
    seen.add(c.name);
  }
  return cases;
}
