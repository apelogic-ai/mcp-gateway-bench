# upstream/

`db-mcp` over streamable HTTP at `:8080/mcp`, with the bundled Chinook
playground connection pre-installed via `db_mcp.playground.install_playground()`.

## Profiles

Today the only profile is **playground** (Chinook SQLite). Other databases
(Postgres, ClickHouse, MySQL, Trino, DuckDB, REST) will live as additional
compose files / build args. The profile knobs are:

- `CONNECTION_NAME` — which connection db-mcp activates (default: `playground`)
- `MCP_TRANSPORT=http` — fixed for the harness
- `MCP_HOST`, `MCP_PORT`, `MCP_PATH` — bind address (defaults: `0.0.0.0:8080/mcp`)

## Build context

The Dockerfile pulls the `db-mcp` workspace via a docker-compose
`additional_contexts` mapping (`../../db-mcp`). To build against a different
checkout, override the path in `docker-compose.yaml` or pass `--build-context
db-mcp=/path/to/db-mcp` when invoking `docker buildx build` directly.

## Run

```
make up-upstream      # starts db-mcp on host :8080
make down-upstream    # stops + removes
```

To smoke the upstream **without any gateway in front**:

```
make bench-direct
```

That runs the corpus straight at `http://localhost:8080/mcp` — useful as the
baseline for "is the upstream healthy at all" before pointing fingers at a
gateway.
