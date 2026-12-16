#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
pid_file="$root/.local-run/supervisor.pid"
[[ -f "$pid_file" ]] || exit 0
pid="$(cat "$pid_file")"
if [[ "$pid" =~ ^[1-9][0-9]*$ ]] && [[ "$(ps -p "$pid" -o command=)" == *"$root/scripts/start-local.sh" ]]; then
  kill -TERM "$pid"
else
  rm -f "$pid_file"
fi
