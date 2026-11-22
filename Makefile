# Standard commands for every tool and every human (CONVENTIONS 3a).
# Windows without make: run the commands after each target by hand, or use WSL / Git Bash + make.

COMPOSE      ?= docker compose
COMPOSE_E2E  := $(COMPOSE) -f docker-compose.yml -f docker-compose.e2e.yml
DB_PORT      ?= 55432
TEST_DATABASE_URL ?= postgresql+psycopg://invoice:invoice@localhost:$(DB_PORT)/invoice_test
E2E_EMAIL    ?= e2e-admin@example.com
E2E_PASSWORD ?= e2e-password-not-secret

.PHONY: setup dev down lint typecheck test check eval eval-generate seed create-admin migrate e2e

setup:            ## install Python and UI dependencies
	uv sync --frozen --all-groups
	npm --prefix ui ci

dev:              ## start db + api + worker + ui
	$(COMPOSE) up --build

down:
	$(COMPOSE) down

lint:             ## ruff, formatting, mypy, eslint, prettier, tsc
	uv run ruff check .
	uv run ruff format --check .
	uv run mypy app
	npm --prefix ui run lint
	npm --prefix ui run format:check
	npm --prefix ui run typecheck

typecheck:
	uv run mypy app
	npm --prefix ui run typecheck

test:             ## unit + integration tests against a real Postgres
	@if [ -z "$$CI" ]; then $(COMPOSE) up -d --wait db; fi
	TEST_DATABASE_URL=$(TEST_DATABASE_URL) uv run pytest

check: lint test  ## must pass before every commit

eval:             ## reproduce eval/results.md (uses eval/cache; needs keys only for uncached docs)
	uv run python -m eval.run

eval-generate:    ## regenerate the synthetic invoices + ground truth (pure Python, no system libraries)
	uv run python -m eval.generate

seed:             ## load sample_data/ (and the demo reviewer in demo mode)
	$(COMPOSE) exec api python -m app.seed

create-admin:     ## create the first admin (prompts for email and password)
	$(COMPOSE) exec api python -m app.cli create-admin

migrate:
	uv run alembic upgrade head

e2e:              ## Playwright: upload -> review -> approve -> export, against the full stack
	$(COMPOSE_E2E) up -d --build --wait
	$(COMPOSE_E2E) exec -T api python -m app.cli create-admin --email $(E2E_EMAIL) --password $(E2E_PASSWORD)
	cd ui && E2E_EMAIL=$(E2E_EMAIL) E2E_PASSWORD=$(E2E_PASSWORD) npx playwright test
