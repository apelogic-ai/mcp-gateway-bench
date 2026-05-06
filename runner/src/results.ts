import { summarize, type Summary } from "./metrics";

export type CaseOutcome = {
  name: string;
  kind: "tools/list" | "tools/call";
  ok: boolean;
  latencyMs: number;
  error?: string;
};

export type Report = {
  label: string;
  gatewayUrl: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  cases: CaseOutcome[];
  summary: Summary;
};

export type BuildReportInput = {
  label: string;
  gatewayUrl: string;
  startedAt: Date;
  finishedAt: Date;
  cases: CaseOutcome[];
};

export function buildReport(input: BuildReportInput): Report {
  return {
    label: input.label,
    gatewayUrl: input.gatewayUrl,
    startedAt: input.startedAt.toISOString(),
    finishedAt: input.finishedAt.toISOString(),
    durationMs: input.finishedAt.getTime() - input.startedAt.getTime(),
    cases: input.cases,
    summary: summarize(input.cases.map((c) => ({ ok: c.ok, latencyMs: c.latencyMs }))),
  };
}
