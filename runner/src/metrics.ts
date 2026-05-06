export type CaseResult = { ok: boolean; latencyMs: number };

export type Summary = {
  total: number;
  passed: number;
  failed: number;
  latencyMs: { p50: number | null; p95: number | null };
};

export function percentile(samples: number[], p: number): number {
  if (samples.length === 0) throw new Error("percentile of empty samples");
  if (p < 0 || p > 100) throw new Error("percentile out of range");
  const sorted = [...samples].sort((a, b) => a - b);
  // Nearest-rank: rank = ceil(p/100 * N), 1-indexed.
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[rank - 1]!;
}

export function summarize(results: CaseResult[]): Summary {
  const total = results.length;
  const passed = results.filter((r) => r.ok).length;
  const failed = total - passed;
  const lat = results.map((r) => r.latencyMs);
  return {
    total,
    passed,
    failed,
    latencyMs: {
      p50: lat.length === 0 ? null : percentile(lat, 50),
      p95: lat.length === 0 ? null : percentile(lat, 95),
    },
  };
}
