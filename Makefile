.DEFAULT_GOAL := help

COMPOSE ?= docker compose

.PHONY: help dev dev-detached seed reset reset-seed stop logs config

help:
	@echo "SpaceRead dev shortcuts"
	@echo "  make dev             Build and run the full local stack, with sample data"
	@echo "  make dev-detached    Build and run the stack in the background"
	@echo "  make seed            Add new sample data to a running stack"
	@echo "  make reset           Stop the stack and delete local volumes"
	@echo "  make reset-seed      Delete local volumes and start again in the background"
	@echo "  make stop            Stop containers without deleting volumes"
	@echo "  make logs            Follow Docker compose logs"
	@echo "  make config          Render Docker compose config"

dev:
	$(COMPOSE) up --build

dev-detached:
	$(COMPOSE) up --build -d

seed:
	$(COMPOSE) build migrate seed
	$(COMPOSE) run --rm seed

reset:
	$(COMPOSE) down -v

reset-seed:
	$(COMPOSE) down -v
	$(COMPOSE) up --build -d

stop:
	$(COMPOSE) down

logs:
	$(COMPOSE) logs -f

config:
	$(COMPOSE) config
