import type { Behavior, Latency } from "./config";

export type Rng = () => number;

export type ToolError = { code: number; message: string };
export type BehaviorResult =
  | { kind: "ok"; text: string }
  | { kind: "error"; error: ToolError };

// Deterministic RNG (mulberry32) — used in tests for reproducibility.
// In the running server we just pass `Math.random` as the rng.
export function mulberry32(seed: number): Rng {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Standard-normal sample via Box–Muller (one rng call yields one sample).
function sampleStandardNormal(rng: Rng): number {
  // Avoid log(0).
  let u = rng();
  while (u === 0) u = rng();
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export function sampleLatencyMs(latency: Latency, rng: Rng): number {
  if (latency.kind === "fixed") return latency.ms;
  if (latency.p50 === 0 && latency.p95 === 0) return 0;
  // For a lognormal distribution, log(X) ~ N(mu, sigma^2).
  // p50 = exp(mu); p95 = exp(mu + 1.6448 * sigma).
  // We pick mu, sigma to fit those two points.
  const mu = Math.log(Math.max(latency.p50, 1));
  const z95 = 1.6448536269514722;
  const sigma = Math.max(0, (Math.log(Math.max(latency.p95, 1)) - mu) / z95);
  const x = Math.exp(mu + sigma * sampleStandardNormal(rng));
  return Math.max(0, Math.round(x));
}

export function applyBehavior(
  behavior: Behavior,
  args: Record<string, unknown>,
  rng: Rng,
): BehaviorResult {
  switch (behavior.kind) {
    case "echo":
      return { kind: "ok", text: JSON.stringify(args) };
    case "fail": {
      const fire = behavior.rate >= 1 || (behavior.rate > 0 && rng() < behavior.rate);
      if (fire) return { kind: "error", error: { code: behavior.code, message: behavior.message } };
      return { kind: "ok", text: JSON.stringify(args) };
    }
    case "fixed_text": {
      // Build exactly `bytes` bytes of ASCII (each char is 1 byte in UTF-8).
      const c = "x";
      return { kind: "ok", text: c.repeat(behavior.bytes) };
    }
  }
}
