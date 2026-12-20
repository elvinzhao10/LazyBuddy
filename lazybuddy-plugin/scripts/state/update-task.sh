#!/usr/bin/env bash
# update-task.sh — Update a task's status and optional fields atomically.
# Usage: update-task.sh <run_id> <task_id> <new_status> [key=value ...]
set -euo pipefail

RUN_ID="${1:-}"
TASK_ID="${2:-}"
NEW_STATUS="${3:-}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$SCRIPT_DIR/state-paths.sh"

if ! state_require_safe_run_id "$RUN_ID"; then
    exit 1
fi
if [ -z "$TASK_ID" ] || [ -z "$NEW_STATUS" ]; then
    echo "Usage: update-task.sh <run_id> <task_id> <new_status> [key=value ...]" >&2
    exit 1
fi

CWD="${CWD:-.}"
state_require_run_dir "$CWD" "$RUN_ID" || exit 1
state_require_existing_run_file "$STATE_RUN_DIR/state.json" "state.json" || exit 1
exec python3 "$SCRIPT_DIR/run_controller.py" update_task "$STATE_RUN_DIR" "$TASK_ID" "$NEW_STATUS" "${@:4}"
