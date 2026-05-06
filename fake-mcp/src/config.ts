import { parse as parseYaml } from "yaml";
import { z } from "zod";

const listenSchema = z
  .object({
    port: z.number().int().positive(),
    path: z.string().startsWith("/"),
  })
  .strict();

const fixedLatency = z
  .object({
    kind: z.literal("fixed"),
    ms: z.number().int().min(0),
  })
  .strict();

const lognormalLatency = z
  .object({
    kind: z.literal("lognormal"),
    p50: z.number().int().min(0),
    p95: z.number().int().min(0),
  })
  .strict();

const latencySchema = z
  .discriminatedUnion("kind", [fixedLatency, lognormalLatency])
  .refine(
    (l) => l.kind !== "lognormal" || l.p95 >= l.p50,
    { message: "lognormal: p95 must be >= p50" },
  );

const echoBehavior = z.object({ kind: z.literal("echo") }).strict();
const failBehavior = z
  .object({
    kind: z.literal("fail"),
    rate: z.number().min(0).max(1).default(1),
    code: z.number().int().default(-32603),
    message: z.string().default("simulated failure"),
  })
  .strict();
const fixedTextBehavior = z
  .object({
    kind: z.literal("fixed_text"),
    bytes: z.number().int().positive(),
  })
  .strict();

const behaviorSchema = z.discriminatedUnion("kind", [echoBehavior, failBehavior, fixedTextBehavior]);

const namedTool = z
  .object({
    name: z.string().min(1),
    description: z.string().optional(),
    latency: latencySchema.default({ kind: "fixed", ms: 0 }),
    behavior: behaviorSchema.default({ kind: "echo" }),
  })
  .strict()
  .transform((t) => ({ kind: "named" as const, ...t }));

const synthTool = z
  .object({
    pattern: z.string().min(1).refine((p) => p.includes("{i}"), {
      message: "pattern must contain {i}",
    }),
    count: z.number().int().positive(),
    description: z.string().optional(),
    latency: latencySchema.default({ kind: "fixed", ms: 0 }),
    behavior: behaviorSchema.default({ kind: "echo" }),
  })
  .strict()
  .transform((t) => ({ kind: "synth" as const, ...t }));

// Discriminate by presence of `name` vs `pattern`. Zod's union gives a
// confusing error otherwise; this surfaces the intent before validation.
const toolSchema = z.preprocess((raw) => {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const r = raw as Record<string, unknown>;
    if ("name" in r && !("pattern" in r)) return r;
    if ("pattern" in r && !("name" in r)) return r;
  }
  return raw;
}, z.union([namedTool, synthTool]));

const bearerAuth = z.object({ kind: z.literal("bearer"), token: z.string().min(1) }).strict();
const headerAuth = z
  .object({
    kind: z.literal("header"),
    header: z.string().min(1),
    value: z.string().min(1),
  })
  .strict();
const authSchema = z.discriminatedUnion("kind", [bearerAuth, headerAuth]);

const configSchema = z
  .object({
    listen: listenSchema,
    tools: z.array(toolSchema),
    auth: authSchema.optional(),
  })
  .strict();

export type Config = z.infer<typeof configSchema>;
export type ToolConfig = Config["tools"][number];
export type Latency = z.infer<typeof latencySchema>;
export type Behavior = z.infer<typeof behaviorSchema>;
export type AuthConfig = z.infer<typeof authSchema>;

export function parseConfig(yaml: string): Config {
  const trimmed = yaml.trim();
  if (trimmed === "") throw new Error("empty config");
  const raw = parseYaml(trimmed);
  return configSchema.parse(raw);
}
