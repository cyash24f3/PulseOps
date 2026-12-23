-include .env
PULSE_PORT ?= 8013
FIXTURE_PORT ?= 8113
PULSE_DATA ?= data
export PULSE_PORT FIXTURE_PORT PULSE_DATA
PY = .venv/bin/python
.PHONY: setup build start stop demo timeout-demo benchmark test verify healthy slow fail stop-api start-api
setup:
	uv sync --frozen --python 3.12
	npm --prefix frontend ci --no-audit --no-fund
	$(MAKE) build
build:
	npm --prefix frontend run build
start:
	$(PY) -m pulseops.local start
stop:
	$(PY) -m pulseops.local stop
start-api:
	$(PY) -m pulseops.local start main
stop-api:
	$(PY) -m pulseops.local stop main
demo:
	$(PY) -m pulseops.demo
timeout-demo:
	$(PY) -m pulseops.demo --slow
benchmark:
	$(PY) -m pulseops.benchmark
test:
	.venv/bin/ruff check pulseops tests scripts
	.venv/bin/ruff format --check pulseops tests scripts
	$(PY) -m pytest -q
verify:
	$(PY) -m pulseops.verify
healthy slow:
	$(PY) -m pulseops.fixture $@
fail:
	$(PY) -m pulseops.fixture 503
