# fake-mcp

Programmable fake MCP upstream for the bench. Drop-in replacement for
db-mcp when you want to **hold the upstream constant** and vary one knob
at a time (tool count, latency, error rate, response size, auth).

The bench's three real upstreams (db-mcp, plus anything you wire later)
have one fixed shape each. The fake is what lets you answer questions
db-mcp can't:

- "How does Lunar's `<server>__` tool prefix scale at 1000 tools?"
- "What's agentgateway's *overhead* in ms, separate from upstream RTT?"
  (run with `latency.kind: fixed, ms: 0` to hold the upstream at zero)
- "Does Obot retry / circuit-break a flaky upstream? At what threshold?"
  (run with `behavior.kind: fail, rate: 0.3`)
- "Does the gateway forward `Mcp-Session-Id` correctly across multiple
  POSTs?" (any echo tool is enough; the same session should reach the
  same fake instance across calls.)

## Knobs

```yaml
listen:
  port: 8080         # in-container port; map to host via docker-compose
  path: /mcp

# Optional inbound auth — used to test gateways that proxy to auth-required
# upstreams. Choose at most one.
auth:
  kind: bearer
  token: bench-fake-token
# OR
# auth:
#   kind: header
#   header: x-fake-key
#   value: bench-key

tools:
  # Synthesized: N tools matching a pattern, sharing the same behavior.
  - pattern: "ro_tool_{i}"  # `{i}` is required; replaced with 0..count-1
    count: 50
    description: "synthesized read-only tools"
    latency:
      kind: lognormal       # or `fixed: { ms: <int> }`
      p50: 20
      p95: 200
    behavior:
      kind: echo            # echo args back as JSON text

  # Named: a single tool with bespoke behavior.
  - name: slow
    latency: { kind: fixed, ms: 5000 }   # for cancellation/timeout testing
    behavior: { kind: echo }

  - name: flaky
    behavior:
      kind: fail
      rate: 0.3              # 0..1 — fraction of calls that error out
      code: -32603           # JSON-RPC error code surfaced in the response
      message: "simulated upstream failure"

  - name: big
    behavior:
      kind: fixed_text
      bytes: 1048576         # response of exactly N bytes, ASCII payload

  - name: always_fail
    behavior: { kind: fail, rate: 1, code: -32601, message: "method not allowed" }
```

### Behaviors

| Kind | What it returns |
|---|---|
| `echo` | `{"content":[{"type":"text","text":<JSON of args>}]}` — caller args round-trip. |
| `fail` | Throws inside the tool handler. The MCP SDK marshals to `{isError: true, content:[{type:"text", text: <message>}]}` — that's tool-level failure (distinct from JSON-RPC protocol errors). `rate: 0..1` controls the fraction; `code` and `message` are surfaced in the message. |
| `fixed_text` | A response whose UTF-8 byte length is exactly `bytes`. ASCII filler. |

### Latency

| Kind | Description |
|---|---|
| `fixed` | Sleep `ms` before producing the result. Set `ms: 0` to measure pure gateway overhead. |
| `lognormal` | Two-parameter `(p50, p95)` lognormal — fits a curve through those two percentiles. Verified empirically in `test/behavior.test.ts`. |

## Running

```
make up-fake          # docker-compose up; mounts examples/sample.yaml
make down-fake
make fake-test        # bun test (unit + integration)
make fake-build       # rebuild image
```

The compose file joins the bench's shared `mcp-bench` docker network as
`fake-mcp:8080` so any gateway profile can target it as an upstream.
Host port: `:9090`.

For ad-hoc runs without docker:

```
cd fake-mcp
bun install
bun run src/main.ts examples/smoke.yaml
```

## Files

- `src/config.ts` — YAML → typed config (zod)
- `src/synth.ts` — pattern / named tool expansion
- `src/behavior.ts` — pure latency + behavior simulator (deterministic with
  a seeded RNG; tests cover the lognormal curve)
- `src/server.ts` — MCP `McpServer` wired with `StreamableHTTPServerTransport`
  and an in-process auth gate
- `src/main.ts` — CLI entry; reads `CONFIG_PATH` env or first arg
- `examples/sample.yaml` — exercises every behavior
- `examples/smoke.yaml` — minimal config for tests / smoke

## Tests

`bun test` runs:

- `test/config.test.ts` — schema parse, valid/invalid configs (11)
- `test/synth.test.ts` — pattern expansion, dedup, ordering (6)
- `test/behavior.test.ts` — latency sampling (statistical), behavior
  branches (9)
- `test/integration.test.ts` — end-to-end via SDK client + raw fetch:
  tools/list, echo, fail (isError), fixed_text size, fixed latency,
  bearer auth (good/bad), header auth (good/bad), 404 (10)

36 tests total.

## What this unlocks for the bench

Three workflows:

1. **Replace db-mcp.** Swap `fake-mcp` in as the upstream of any gateway.
   Use the existing corpus, change behavior expectations.
2. **Stack alongside db-mcp.** Register both upstreams in a multi-upstream
   gateway (Lunar, Obot) — fake gives controlled scenarios while db-mcp
   gives realistic shape.
3. **Drive perf-shaped corpora.** Fix the upstream at `latency.fixed.ms: 0`
   and `behavior: echo`; any latency the bench measures is gateway
   overhead, not upstream noise. Compare across gateways to fill a clean
   "overhead" column in the report.
