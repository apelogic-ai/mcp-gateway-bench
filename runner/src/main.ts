#!/usr/bin/env bun
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseArgs } from "./cli";
import { parseCorpus } from "./corpus";
import { executeCase } from "./executor";
import { connect } from "./mcpClient";
import { buildReport, type CaseOutcome } from "./results";

async function run(): Promise<number> {
  const cfg = parseArgs(process.argv.slice(2), process.env);
  const corpusPath = resolve(cfg.corpus);
  const outPath = resolve(cfg.out);

  const cases = parseCorpus(readFileSync(corpusPath, "utf8"));

  const startedAt = new Date();
  const { client, close } = await connect({
    url: cfg.gatewayUrl,
    token: cfg.token,
    apiKeyHeader: cfg.apiKeyHeader,
    apiKey: cfg.apiKey,
  });

  const outcomes: CaseOutcome[] = [];
  try {
    for (const c of cases) {
      const outcome = await executeCase(c, client, {
        toolPrefix: cfg.toolPrefix,
        serverPrefixes: cfg.serverPrefixes,
      });
      outcomes.push(outcome);
      const tag = outcome.ok ? "PASS" : "FAIL";
      const err = outcome.error ? ` (${outcome.error})` : "";
      console.log(`[${tag}] ${outcome.name} ${outcome.latencyMs}ms${err}`);
    }
  } finally {
    await close();
  }
  const finishedAt = new Date();

  const report = buildReport({
    label: cfg.label,
    gatewayUrl: cfg.gatewayUrl,
    startedAt,
    finishedAt,
    cases: outcomes,
  });

  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify(report, null, 2) + "\n");

  console.log(
    `\n${report.summary.passed}/${report.summary.total} pass, p50=${report.summary.latencyMs.p50}ms p95=${report.summary.latencyMs.p95}ms`,
  );
  console.log(`wrote ${outPath}`);

  return report.summary.failed === 0 ? 0 : 1;
}

run().then((code) => process.exit(code)).catch((err) => {
  console.error(err);
  process.exit(2);
});
