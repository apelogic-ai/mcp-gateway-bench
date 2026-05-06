# db-mcp upstream for the gateway-bench harness.
# Serves db-mcp over streamable HTTP at :8080/mcp with the bundled
# Chinook playground connection pre-installed.
#
# Build context comes from two named contexts:
#   - default: ./upstream         (this Dockerfile + any local overlays)
#   - db-mcp:  ../db-mcp          (the db-mcp workspace)

FROM python:3.13-slim AS base

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    UV_LINK_MODE=copy \
    UV_COMPILE_BYTECODE=1

RUN apt-get update \
 && apt-get install -y --no-install-recommends curl ca-certificates git \
 && rm -rf /var/lib/apt/lists/*

RUN pip install --no-cache-dir uv

# Bring in the db-mcp workspace from the named build context.
WORKDIR /src/db-mcp
COPY --from=db-mcp . .

# Install just the mcp-server package + its workspace deps.
RUN uv sync --package db-mcp-server

# Pre-install the Chinook playground connection into the image's HOME.
# Idempotent: install_playground() is a no-op if already installed.
ENV HOME=/root
RUN uv run --package db-mcp-server python -c \
    "from db_mcp.playground import install_playground; r = install_playground(); print(r); assert r['success'], r"

# MCP HTTP transport settings (db-mcp-server reads these at startup).
ENV CONNECTION_NAME=playground \
    MCP_TRANSPORT=http \
    MCP_HOST=0.0.0.0 \
    MCP_PORT=8080 \
    MCP_PATH=/mcp

EXPOSE 8080

# Healthcheck hits the MCP endpoint with a HEAD; gateway smoke tests will
# also confirm liveness at the protocol level.
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=5 \
    CMD curl -fsS -o /dev/null -X POST http://127.0.0.1:8080/mcp \
        -H 'content-type: application/json' \
        -d '{"jsonrpc":"2.0","id":0,"method":"ping"}' || exit 1

CMD ["uv", "run", "--package", "db-mcp-server", "db-mcp-server"]
