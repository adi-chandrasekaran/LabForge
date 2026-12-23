#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"
python="$root/.venv/bin/python"
vite="$root/node_modules/vite/bin/vite.js"
run_dir="$root/.local-run"
pid_file="$run_dir/supervisor.pid"
backend_port="${BACKEND_PORT:-8000}"
frontend_port="${FRONTEND_PORT:-5173}"
backend="http://127.0.0.1:$backend_port"
frontend="http://127.0.0.1:$frontend_port"
backend_pid=
frontend_pid=

if [[ ! -x "$python" || ! -f "$vite" ]]; then
  echo "Install the local dependencies first. See docs/operations/local-development.md." >&2
  exit 1
fi
if ! "$python" -c 'import uvicorn, fastapi, sqlalchemy' >/dev/null 2>&1; then
  echo "Install the backend dependencies with .venv/bin/python -m pip install -r requirements-dev.txt." >&2
  exit 1
fi

mkdir -p "$run_dir"
if ! (set -o noclobber; printf '%s\n' "$$" > "$pid_file") 2>/dev/null; then
  echo "A local run is registered. Run 'make stop' before restarting." >&2
  exit 1
fi

cleanup() {
  local pid
  for pid in "$frontend_pid" "$backend_pid"; do
    if [[ -n "$pid" ]]; then kill "$pid" 2>/dev/null || true; fi
  done
  wait || true
  rm -f "$pid_file"
}
trap cleanup EXIT
trap 'exit 0' INT TERM

wait_for_service() {
  local url="$1" pid="$2" log="$3" attempt
  for ((attempt=0; attempt<80; attempt++)); do
    kill -0 "$pid" 2>/dev/null || break
    if curl --max-time 1 -fsS "$url" >/dev/null 2>&1; then return 0; fi
    sleep 0.25
  done
  echo "LabForge could not start at $url. Log: $log" >&2
  tail -30 "$log" >&2
  return 1
}

for port in "$backend_port" "$frontend_port"; do
  if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
    echo "Port $port is already in use. Set BACKEND_PORT or FRONTEND_PORT to a free port." >&2
    exit 1
  fi
done

backend_args=(backend.app.main:app --host 127.0.0.1 --port "$backend_port")
if [[ -f .env ]]; then backend_args+=(--env-file .env); fi
NMR_LAB_AUTH_BACKEND="${NMR_LAB_AUTH_BACKEND:-local}" "$python" -m uvicorn "${backend_args[@]}" >"$run_dir/backend.log" 2>&1 &
backend_pid=$!
wait_for_service "$backend/api/v1/health" "$backend_pid" "$run_dir/backend.log"

LABFORGE_API_TARGET="$backend" node "$vite" --host 127.0.0.1 --port "$frontend_port" --strictPort >"$run_dir/frontend.log" 2>&1 &
frontend_pid=$!
wait_for_service "$frontend/api/v1/health" "$frontend_pid" "$run_dir/frontend.log"

printf 'LabForge is ready at %s\nAPI docs at %s/docs\nLogs in %s\n' "$frontend" "$backend" "$run_dir"
while kill -0 "$backend_pid" 2>/dev/null && kill -0 "$frontend_pid" 2>/dev/null; do sleep 1; done
echo "A LabForge process exited. See $run_dir for logs." >&2
exit 1
