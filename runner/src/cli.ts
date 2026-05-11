export type Config = {
  gatewayUrl: string;
  corpus: string;
  out: string;
  label: string;
  token?: string;
  apiKeyHeader?: string;
  apiKey?: string;
  toolPrefix?: string;
  serverPrefixes?: Record<string, string>;
};

const REQUIRED = ["--gateway-url", "--corpus", "--out", "--label"] as const;
const KNOWN = new Set([
  ...REQUIRED,
  "--token",
  "--api-key-header",
  "--api-key",
  "--tool-prefix",
  "--server-prefixes",
]);

function parseServerPrefixes(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of raw.split(",")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 0) {
      throw new Error(`--server-prefixes: missing '=' in entry: ${trimmed}`);
    }
    const k = trimmed.slice(0, eq).trim();
    const v = trimmed.slice(eq + 1);
    if (!k) throw new Error(`--server-prefixes: empty server name in entry: ${trimmed}`);
    out[k] = v;
  }
  return out;
}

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
    ...(map.has("--server-prefixes")
      ? { serverPrefixes: parseServerPrefixes(map.get("--server-prefixes")!) }
      : {}),
  };
}
