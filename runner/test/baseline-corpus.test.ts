import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseCorpus } from "../src/corpus";

describe("corpus/baseline.yaml", () => {
  const yaml = readFileSync(
    join(import.meta.dir, "..", "..", "corpus", "baseline.yaml"),
    "utf8",
  );
  const cases = parseCorpus(yaml);

  test("has discovery, read, and policy cases", () => {
    const names = cases.map((c) => c.name);
    expect(names).toContain("list-tools");
    expect(names).toContain("sample-track");
    expect(names).toContain("rbac-write-denied");
  });

  test("rbac case expects failure (passthrough gateways will fail it)", () => {
    const rbac = cases.find((c) => c.name === "rbac-write-denied");
    expect(rbac?.expect.ok).toBe(false);
  });

  test("all read-path cases target the playground connection", () => {
    const reads = cases.filter(
      (c) => c.kind === "tools/call" && c.tool !== "protocol",
    );
    for (const c of reads) {
      if (c.kind !== "tools/call") continue;
      expect(c.args).toHaveProperty("connection", "playground");
    }
  });
});
