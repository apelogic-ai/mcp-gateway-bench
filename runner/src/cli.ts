export type Config = {
  gatewayUrl: string;
  corpus: string;
  out: string;
  label: string;
  token?: string;
  apiKeyHeader?: string;
  apiKey?: string;
  toolPrefix?: string;
};

const REQUIRED = ["--gateway-url", "--corpus", "--out", "--label"] as const;
const KNOWN = new Set([
  ...REQUIRED,
  "--token",
  "--api-key-header",
  "--api-key",
  "--tool-prefix",
]);

export function parseArgs(argv: string[], env: Record<string, string | undefined> = {}): Config {
  const map = new Map<string, string>();
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (!flag || !flag.startsWith("--")) throw new Error(`expected flag, got: ${flag}`);
    if (!KNOWN.has(flag)) throw new Error(`unknown flag: ${flag}`);
    if (value === undefined) throw new Error(`missing value for ${flag}`);
    map.set(flag, value);
  }

  for (const r of REQUIRED) {
    if (!map.has(r)) throw new Error(`missing required flag: ${r}`);
  }

  const token = map.get("--token") ?? env.MCPGW_TOKEN;
  const apiKeyHeader = map.get("--api-key-header");
  const apiKey = map.get("--api-key") ?? env.MCPGW_API_KEY;

  if (apiKeyHeader && !apiKey) {
    throw new Error("--api-key-header requires --api-key (or MCPGW_API_KEY env)");
  }
  if (apiKey && !apiKeyHeader) {
    throw new Error("--api-key requires --api-key-header");
  }
  if (token && apiKey) {
    throw new Error("--token and --api-key are mutually exclusive");
  }

  return {
    gatewayUrl: map.get("--gateway-url")!,
    corpus: map.get("--corpus")!,
    out: map.get("--out")!,
    label: map.get("--label")!,
    ...(token ? { token } : {}),
    ...(apiKeyHeader ? { apiKeyHeader } : {}),
    ...(apiKey ? { apiKey } : {}),
    ...(map.has("--tool-prefix") ? { toolPrefix: map.get("--tool-prefix")! } : {}),
  };
}
