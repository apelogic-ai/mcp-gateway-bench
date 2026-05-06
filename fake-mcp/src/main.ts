#!/usr/bin/env bun
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseConfig } from "./config";
import { buildServer } from "./server";

async function run(): Promise<void> {
  const path = process.env.CONFIG_PATH ?? process.argv[2];
  if (!path) {
    console.error("usage: fake-mcp <config.yaml>  (or set CONFIG_PATH)");
    process.exit(2);
  }
  const yaml = readFileSync(resolve(path), "utf8");
  const cfg = parseConfig(yaml);
  const handle = await buildServer(cfg);
  console.log(`fake-mcp listening on ${handle.url}`);
  if (cfg.auth) console.log(`auth: ${cfg.auth.kind}`);
  console.log(`tools: ${cfg.tools.length} block(s)`);

  const shutdown = async () => {
    console.log("\nshutting down");
    await handle.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
