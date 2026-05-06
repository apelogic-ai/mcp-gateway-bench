import { describe, expect, test } from "bun:test";
import {
  applyBehavior,
  sampleLatencyMs,
  type Rng,
  mulberry32,
  type ToolError,
} from "../src/behavior";

const seeded = (seed: number): Rng => mulberry32(seed);

describe("sampleLatencyMs", () => {
  test("fixed returns the configured value", () => {
    expect(sampleLatencyMs({ kind: "fixed", ms: 0 }, seeded(1))).toBe(0);
    expect(sampleLatencyMs({ kind: "fixed", ms: 100 }, seeded(1))).toBe(100);
  });

  test("lognormal: median is approximately p50", () => {
    const samples = Array.from({ length: 5000 }, (_, i) =>
      sampleLatencyMs({ kind: "lognormal", p50: 50, p95: 250 }, seeded(i + 1)),
    );
    samples.sort((a, b) => a - b);
    const median = samples[Math.floor(samples.length / 2)]!;
    // Allow ±20% — finite-sample noise.
    expect(median).toBeGreaterThan(40);
    expect(median).toBeLessThan(60);
  });

  test("lognormal: p95 sample matches configured p95 within tolerance", () => {
    const samples = Array.from({ length: 5000 }, (_, i) =>
      sampleLatencyMs({ kind: "lognormal", p50: 50, p95: 250 }, seeded(i + 1)),
    );
    samples.sort((a, b) => a - b);
    const p95 = samples[Math.floor(samples.length * 0.95)]!;
    expect(p95).toBeGreaterThan(200);
    expect(p95).toBeLessThan(310);
  });

  test("lognormal returns 0 when p50 == 0 and p95 == 0", () => {
    expect(sampleLatencyMs({ kind: "lognormal", p50: 0, p95: 0 }, seeded(7))).toBe(0);
  });
});

describe("applyBehavior", () => {
  const ok = (r: ReturnType<typeof applyBehavior>): r is { kind: "ok"; text: string } =>
    r.kind === "ok";
  const err = (r: ReturnType<typeof applyBehavior>): r is { kind: "error"; error: ToolError } =>
    r.kind === "error";

  test("echo returns JSON of args", () => {
    const r = applyBehavior({ kind: "echo" }, { x: 1, name: "alice" }, seeded(1));
    expect(ok(r)).toBe(true);
    if (ok(r)) {
      const decoded = JSON.parse(r.text);
      expect(decoded).toEqual({ x: 1, name: "alice" });
    }
  });

  test("fixed_text returns text of exactly N bytes", () => {
    const r = applyBehavior({ kind: "fixed_text", bytes: 1024 }, {}, seeded(1));
    expect(ok(r)).toBe(true);
    if (ok(r)) expect(new TextEncoder().encode(r.text).length).toBe(1024);
  });

  test("fail with rate=1 always errors", () => {
    for (let i = 0; i < 50; i++) {
      const r = applyBehavior(
        { kind: "fail", rate: 1, code: -32603, message: "boom" },
        {},
        seeded(i),
      );
      expect(err(r)).toBe(true);
      if (err(r)) {
        expect(r.error.code).toBe(-32603);
        expect(r.error.message).toBe("boom");
      }
    }
  });

  test("fail with rate=0 never errors", () => {
    for (let i = 0; i < 50; i++) {
      const r = applyBehavior(
        { kind: "fail", rate: 0, code: -32603, message: "x" },
        {},
        seeded(i),
      );
      expect(ok(r)).toBe(true);
    }
  });

  test("fail with rate=0.5 has empirical rate near 0.5", () => {
    const N = 2000;
    let fails = 0;
    for (let i = 0; i < N; i++) {
      const r = applyBehavior(
        { kind: "fail", rate: 0.5, code: -1, message: "x" },
        {},
        seeded(i),
      );
      if (err(r)) fails++;
    }
    const observed = fails / N;
    expect(observed).toBeGreaterThan(0.45);
    expect(observed).toBeLessThan(0.55);
  });
});
