import { describe, expect, test } from "bun:test";
import { percentile, summarize } from "../src/metrics";

describe("percentile", () => {
  test("p50 of 1..10 is 5 or 6 (nearest-rank)", () => {
    const samples = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    expect(percentile(samples, 50)).toBe(5);
  });

  test("p95 of 1..100 is 95", () => {
    const samples = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(percentile(samples, 95)).toBe(95);
  });

  test("single sample returns itself", () => {
    expect(percentile([42], 50)).toBe(42);
    expect(percentile([42], 95)).toBe(42);
  });

  test("empty samples throws", () => {
    expect(() => percentile([], 50)).toThrow();
  });

  test("ignores order of input", () => {
    expect(percentile([10, 1, 5, 3, 8], 50)).toBe(5);
  });
});

describe("summarize", () => {
  test("counts pass/fail and computes percentiles over passing+failing", () => {
    const results = [
      { ok: true, latencyMs: 10 },
      { ok: true, latencyMs: 20 },
      { ok: false, latencyMs: 30 },
      { ok: true, latencyMs: 40 },
    ];
    const s = summarize(results);
    expect(s.total).toBe(4);
    expect(s.passed).toBe(3);
    expect(s.failed).toBe(1);
    expect(s.latencyMs.p50).toBeGreaterThanOrEqual(20);
    expect(s.latencyMs.p95).toBe(40);
  });

  test("zero results gives zero counts and null percentiles", () => {
    const s = summarize([]);
    expect(s.total).toBe(0);
    expect(s.latencyMs.p50).toBeNull();
    expect(s.latencyMs.p95).toBeNull();
  });
});
