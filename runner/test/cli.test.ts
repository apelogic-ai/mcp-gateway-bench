import { describe, expect, test } from "bun:test";
import { parseArgs } from "../src/cli";

describe("parseArgs", () => {
  test("parses all required flags", () => {
    const cfg = parseArgs([
      "--gateway-url", "http://localhost:8081/mcp",
      "--corpus", "../corpus/baseline.yaml",
      "--out", "../results/x.json",
      "--label", "bifrost",
    ]);
    expect(cfg.gatewayUrl).toBe("http://localhost:8081/mcp");
    expect(cfg.corpus).toBe("../corpus/baseline.yaml");
    expect(cfg.out).toBe("../results/x.json");
    expect(cfg.label).toBe("bifrost");
    expect(cfg.token).toBeUndefined();
  });

  test("token comes from --token flag", () => {
    const cfg = parseArgs([
      "--gateway-url", "u",
      "--corpus", "c",
      "--out", "o",
      "--label", "l",
      "--token", "abc",
    ]);
    expect(cfg.token).toBe("abc");
  });

  test("token falls back to env MCPGW_TOKEN", () => {
    const cfg = parseArgs(
      ["--gateway-url", "u", "--corpus", "c", "--out", "o", "--label", "l"],
      { MCPGW_TOKEN: "from-env" },
    );
    expect(cfg.token).toBe("from-env");
  });

  test("api-key flags set apiKey + apiKeyHeader", () => {
    const cfg = parseArgs([
      "--gateway-url", "u",
      "--corpus", "c",
      "--out", "o",
      "--label", "l",
      "--api-key-header", "x-lunar-api-key",
      "--api-key", "secret123",
    ]);
    expect(cfg.apiKeyHeader).toBe("x-lunar-api-key");
    expect(cfg.apiKey).toBe("secret123");
  });

  test("api-key falls back to env MCPGW_API_KEY", () => {
    const cfg = parseArgs(
      [
        "--gateway-url", "u",
        "--corpus", "c",
        "--out", "o",
        "--label", "l",
        "--api-key-header", "x-lunar-api-key",
      ],
      { MCPGW_API_KEY: "from-env" },
    );
    expect(cfg.apiKey).toBe("from-env");
  });

  test("--api-key-header without --api-key (and no env) throws", () => {
    expect(() =>
      parseArgs([
        "--gateway-url", "u",
        "--corpus", "c",
        "--out", "o",
        "--label", "l",
        "--api-key-header", "x-lunar-api-key",
      ]),
    ).toThrow(/--api-key/);
  });

  test("--api-key without --api-key-header throws", () => {
    expect(() =>
      parseArgs([
        "--gateway-url", "u",
        "--corpus", "c",
        "--out", "o",
        "--label", "l",
        "--api-key", "secret",
      ]),
    ).toThrow(/--api-key-header/);
  });

  test("--server-prefixes parses key=value pairs", () => {
    const cfg = parseArgs([
      "--gateway-url", "u",
      "--corpus", "c",
      "--out", "o",
      "--label", "l",
      "--server-prefixes", "db-mcp=db-mcp__,fake-mcp=fake-mcp__",
    ]);
    expect(cfg.serverPrefixes).toEqual({ "db-mcp": "db-mcp__", "fake-mcp": "fake-mcp__" });
  });

  test("--server-prefixes with empty value is allowed (server with no prefix)", () => {
    const cfg = parseArgs([
      "--gateway-url", "u",
      "--corpus", "c",
      "--out", "o",
      "--label", "l",
      "--server-prefixes", "db-mcp=,fake-mcp=fake_",
    ]);
    expect(cfg.serverPrefixes).toEqual({ "db-mcp": "", "fake-mcp": "fake_" });
  });

  test("--server-prefixes rejects malformed entries", () => {
    expect(() =>
      parseArgs([
        "--gateway-url", "u",
        "--corpus", "c",
        "--out", "o",
        "--label", "l",
        "--server-prefixes", "noequalsign",
      ]),
    ).toThrow(/server-prefixes/);
  });

  test("--tool-prefix sets toolPrefix", () => {
    const cfg = parseArgs([
      "--gateway-url", "u",
      "--corpus", "c",
      "--out", "o",
      "--label", "l",
      "--tool-prefix", "db-mcp__",
    ]);
    expect(cfg.toolPrefix).toBe("db-mcp__");
  });

  test("--token and --api-key are mutually exclusive", () => {
    expect(() =>
      parseArgs([
        "--gateway-url", "u",
        "--corpus", "c",
        "--out", "o",
        "--label", "l",
        "--token", "jwt",
        "--api-key-header", "x-lunar-api-key",
        "--api-key", "secret",
      ]),
    ).toThrow(/mutually exclusive/);
  });

  test("missing required flag throws", () => {
    expect(() =>
      parseArgs(["--gateway-url", "u", "--corpus", "c", "--out", "o"]),
    ).toThrow(/--label/);
  });

  test("unknown flag throws", () => {
    expect(() =>
      parseArgs([
        "--gateway-url", "u",
        "--corpus", "c",
        "--out", "o",
        "--label", "l",
        "--bogus", "x",
      ]),
    ).toThrow(/--bogus/);
  });
});
