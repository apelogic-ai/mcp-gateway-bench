import { describe, expect, test } from "bun:test";
import { buildReport } from "../src/results";

describe("buildReport", () => {
  test("assembles label, urls, timing, cases, summary", () => {
    const startedAt = new Date("2026-05-05T12:00:00Z");
    const finishedAt = new Date("2026-05-05T12:00:01Z");
    const report = buildReport({
      label: "bifrost",
      gatewayUrl: "http://localhost:8081/mcp",
      startedAt,
      finishedAt,
      cases: [
        { name: "list-tools", kind: "tools/list", ok: true, latencyMs: 10 },
        { name: "rbac-denied", kind: "tools/call", ok: false, latencyMs: 30, error: "denied" },
      ],
    });
    expect(report.label).toBe("bifrost");
    expect(report.gatewayUrl).toBe("http://localhost:8081/mcp");
    expect(report.startedAt).toBe(startedAt.toISOString());
    expect(report.finishedAt).toBe(finishedAt.toISOString());
    expect(report.durationMs).toBe(1000);
    expect(report.cases).toHaveLength(2);
    expect(report.summary.total).toBe(2);
    expect(report.summary.passed).toBe(1);
    expect(report.summary.failed).toBe(1);
  });

  test("serializes to deterministic JSON (key order matches insertion)", () => {
    const report = buildReport({
      label: "x",
      gatewayUrl: "u",
      startedAt: new Date(0),
      finishedAt: new Date(0),
      cases: [],
    });
    const json = JSON.stringify(report);
    // Top-level key order should be stable for diff-friendliness.
    const keys = Object.keys(report);
    expect(keys).toEqual([
      "label",
      "gatewayUrl",
      "startedAt",
      "finishedAt",
      "durationMs",
      "cases",
      "summary",
    ]);
    expect(json).toContain('"label":"x"');
  });
});
