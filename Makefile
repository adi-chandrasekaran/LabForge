SHELL := /bin/bash

.PHONY: dev start local stop kill clean-ports

dev: start

local: start

start:
	@bash "$(CURDIR)/scripts/start-local.sh"

stop:
	@bash "$(CURDIR)/scripts/stop-local.sh"

kill: stop

clean-ports: stop
