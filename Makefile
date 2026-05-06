SHELL := /bin/bash
.PHONY: help up-network up-upstream down-upstream \
        bench-direct \
        up-hydra down-hydra mint-token \
        bench-agentgateway up-agentgateway down-agentgateway \
        bench-lunar up-lunar down-lunar \
        bench-obot up-obot down-obot \
        up-fake down-fake fake-test fake-build \
        runner-install runner-test

UPSTREAM_COMPOSE     := docker compose -f upstream/docker-compose.yaml
HYDRA_COMPOSE        := docker compose -f gateways/_shared/hydra.yaml
AGENTGATEWAY_COMPOSE := docker compose -f gateways/agentgateway/docker-compose.yaml
LUNAR_COMPOSE        := docker compose -f gateways/lunar/docker-compose.yaml
FAKE_COMPOSE         := docker compose -f fake-mcp/docker-compose.yaml

GATEWAY_URL ?=
TS := $(shell date -u +%Y%m%dT%H%M%SZ)

help:
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | awk 'BEGIN{FS=":.*?## "}{printf "  %-22s %s\n", $$1, $$2}'

up-network: ## Ensure shared docker network mcp-bench exists
	@docker network inspect mcp-bench >/dev/null 2>&1 || docker network create mcp-bench

up-upstream: up-network ## Start db-mcp HTTP server (chinook seeded) on :8080/mcp
	$(UPSTREAM_COMPOSE) up -d --build

down-upstream: ## Stop db-mcp
	$(UPSTREAM_COMPOSE) down -v

runner-install: ## Install runner deps (bun)
	cd runner && bun install

runner-test: ## Run runner unit tests
	cd runner && bun test

fake-build: ## Build the programmable fake-mcp docker image
	$(FAKE_COMPOSE) build

up-fake: up-network ## Start fake-mcp on host :9090 with examples/sample.yaml
	$(FAKE_COMPOSE) up -d --build

down-fake: ## Stop fake-mcp
	$(FAKE_COMPOSE) down -v

fake-test: ## Run fake-mcp unit + integration tests
	cd fake-mcp && bun test --timeout 10000

bench-direct: up-upstream ## Run corpus directly against db-mcp (no gateway) — upstream smoke test
	@mkdir -p results/direct/$(TS)
	cd runner && bun run src/main.ts \
	  --gateway-url http://localhost:8080/mcp \
	  --corpus ../corpus/baseline.yaml \
	  --out ../results/direct/$(TS)/results.json \
	  --label direct

# --- Bifrost / Portkey ------------------------------------------------------
# Skipped from the bench. See gateways/bifrost/README.md and
# gateways/portkey/README.md for the rationale.

# --- Shared: Ory Hydra OIDC issuer ------------------------------------------
up-hydra: up-network ## Start Ory Hydra (issues JWTs to the harness) on :4444/:4445
	$(HYDRA_COMPOSE) up -d --wait

down-hydra: ## Stop Hydra
	$(HYDRA_COMPOSE) down -v

mint-token: up-hydra ## Mint a client_credentials JWT and print it on stdout
	@gateways/_shared/mint-token.sh

# --- agentgateway (Pattern B: external-issuer trust) ------------------------
up-agentgateway: up-hydra
	$(AGENTGATEWAY_COMPOSE) up -d --build

down-agentgateway:
	$(AGENTGATEWAY_COMPOSE) down -v
	$(HYDRA_COMPOSE) down -v

bench-agentgateway: up-upstream up-agentgateway ## Run corpus through agentgateway (Hydra-issued JWT)
	@mkdir -p results/agentgateway/$(TS)
	@TOKEN=$$(gateways/_shared/mint-token.sh) ; \
	  cd runner && bun run src/main.ts \
	    --gateway-url http://localhost:8081/mcp \
	    --corpus ../corpus/baseline.yaml \
	    --out ../results/agentgateway/$(TS)/results.json \
	    --label agentgateway \
	    --token $$TOKEN

# --- Lunar (Pattern A: own-AS / API-key inbound) ---------------------------
LUNAR_API_KEY ?= bench-lunar-key-not-for-prod

up-lunar: up-network
	$(LUNAR_COMPOSE) up -d --pull always
	@echo "waiting for Lunar to accept MCP traffic..."
	@for i in $$(seq 1 30); do \
	  code=$$(curl -s -o /dev/null -w '%{http_code}' -X POST http://localhost:8082/mcp \
	    -H 'content-type: application/json' \
	    -H 'accept: application/json, text/event-stream' \
	    -H 'x-lunar-api-key: $(LUNAR_API_KEY)' \
	    -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","clientInfo":{"name":"wait","version":"0"},"capabilities":{}}}' || echo 000); \
	  if [ "$$code" = "200" ]; then echo "Lunar ready"; exit 0; fi; \
	  sleep 1; \
	done; \
	echo "Lunar never became ready"; exit 1

down-lunar:
	$(LUNAR_COMPOSE) down -v

bench-lunar: up-upstream up-lunar ## Run corpus through Lunar MCPX (API-key auth, validate_sql blocked)
	@mkdir -p results/lunar/$(TS)
	cd runner && bun run src/main.ts \
	  --gateway-url http://localhost:8082/mcp \
	  --corpus ../corpus/baseline.yaml \
	  --out ../results/lunar/$(TS)/results.json \
	  --label lunar \
	  --api-key-header x-lunar-api-key \
	  --api-key $(LUNAR_API_KEY) \
	  --tool-prefix db-mcp__

# --- Obot (Pattern A: K8s-only, embedded DB, no-auth dev mode) -------------
# Obot is K8s-only — no docker-compose path. The shared mcp-bench docker
# network is irrelevant here; db-mcp is built locally, loaded into kind, and
# deployed as a sibling Service in the cluster. The Obot MCP gateway URL
# is dynamic (`/mcp-connect/<mcp_id>`); up.sh writes it to `.obot-state/mcp-url`.
up-obot: ## Bring up kind + obot helm chart + register db-mcp upstream
	@bash gateways/obot/up.sh

down-obot: ## Tear down kind cluster and stop port-forward
	@bash gateways/obot/down.sh

bench-obot: ## Run corpus through Obot (assumes db-mcp upstream image already built)
	@$(UPSTREAM_COMPOSE) build
	@bash gateways/obot/up.sh
	@mkdir -p results/obot/$(TS)
	@URL=$$(cat gateways/obot/.obot-state/mcp-url) ; \
	 TOKEN=$$(cat gateways/obot/.obot-state/token) ; \
	  echo "bench URL: $$URL" ; \
	  cd runner && bun run src/main.ts \
	    --gateway-url $$URL \
	    --corpus ../corpus/baseline.yaml \
	    --out ../results/obot/$(TS)/results.json \
	    --label obot \
	    --token $$TOKEN
