.PHONY: help install dev build start typecheck lint fmt test test-rust test-web docker-build docker-up docker-down env env-generate env-token clean

SHELL := /bin/bash
PNPM ?= pnpm
CARGO ?= cargo
DOCKER ?= docker
COMPOSE ?= $(DOCKER) compose
COMPOSE_FILE := deployments/docker/docker-compose.yml
IMAGE_NAME ?= rustcache-control-plane
IMAGE_TAG ?= local

help: ## Show available targets
	@awk 'BEGIN {FS = ":.*##"; printf "Targets:\n"} /^[a-zA-Z0-9_.-]+:.*##/ {printf "  %-14s %s\n", $$1, $$2}' $(MAKEFILE_LIST)

install: ## Install frontend dependencies
	$(PNPM) install

dev: ## Run Next.js dashboard (development)
	$(PNPM) dev

build: ## Build frontend and Rust control plane
	$(PNPM) build
	$(CARGO) build --release -p rustcache-control-plane

start: ## Run Next.js dashboard (production)
	$(PNPM) start

typecheck: ## Type-check frontend
	$(PNPM) exec tsc --noEmit

lint: ## Lint Rust and type-check frontend
	$(CARGO) fmt --all -- --check
	$(CARGO) clippy --workspace --all-targets -- -D warnings
	$(PNPM) exec tsc --noEmit

fmt: ## Format Rust code
	$(CARGO) fmt --all

test: test-rust test-web ## Run all tests

test-rust: ## Run Rust tests
	$(CARGO) test --workspace

test-web: ## Run frontend checks
	$(PNPM) exec tsc --noEmit
	$(PNPM) build

docker-build: ## Build control-plane Docker image
	$(DOCKER) build -f deployments/docker/control-plane.Dockerfile -t $(IMAGE_NAME):$(IMAGE_TAG) .

docker-up: ## Start Postgres + MinIO + control plane via Docker Compose
	$(COMPOSE) -f $(COMPOSE_FILE) up --build

docker-down: ## Stop Docker Compose stack
	$(COMPOSE) -f $(COMPOSE_FILE) down

env-generate: ## Generate .env.local from .env.example (does not overwrite)
	@if [ -f .env.local ]; then \
		echo ".env.local already exists; leaving it unchanged"; \
	else \
		cp .env.example .env.local; \
		echo "Created .env.local from .env.example"; \
	fi

env: env-generate ## Alias for env-generate

env-token: ## Generate a CONTROL_PLANE_ADMIN_TOKEN/RACHCE_TOKEN value
	@node scripts/generate-admin-token.mjs

clean: ## Remove build artifacts
	rm -rf .next
	$(CARGO) clean
