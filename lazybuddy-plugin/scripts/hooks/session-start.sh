#!/usr/bin/env bash
# session-start.sh — SessionStart hook: detect active run, load summary, warn if memory missing.
set -euo pipefail

source "$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)/bounded-input.bash"
hook_read_input || exit 0
CWD=$(cat "$HOOK_INPUT_FILE" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('cwd','.'))" 2>/dev/null || echo ".")
PLUGIN_ROOT="${CODEBUDDY_PLUGIN_ROOT:-$(cd "$(dirname "$0")/../.." && pwd)}"

echo "(LazyBuddy v2.0.1): Session starting — checking project state..."

if [ ! -d "$PLUGIN_ROOT" ] || [ ! -x "$PLUGIN_ROOT/scripts/lazybuddy-load-check.sh" ]; then
    echo "SESSIONSTART_READINESS=failed reason=plugin-root-unavailable" >&2
    exit 1
fi

# Bootstrap the .lazybuddy/ directory tree so skills/agents that read
# plans/, context/, drafts/, or runs/ don't crash on a fresh workspace.
# create-run.sh creates runs/<run_id>/ on demand; this ensures the parents exist.
mkdir -p "$CWD/.lazybuddy"/{plans,context,drafts,runs}

if load_check=$(bash "$PLUGIN_ROOT/scripts/lazybuddy-load-check.sh" 2>&1); then
    if grep -q '^PACKAGE_READINESS=full$' <<<"$load_check"; then
        echo "PACKAGE_READINESS=full"
        echo "READINESS_SCOPE=package-ready"
        echo "Package files are ready. Host activation, runtime loading, and MCP status remain unchecked."
        echo "SESSIONSTART_READINESS=full"
    elif grep -q '^PACKAGE_READINESS=degraded$' <<<"$load_check"; then
        echo "$load_check"
        echo "SESSIONSTART_READINESS=degraded"
    else
        echo "$load_check"
        echo "SESSIONSTART_READINESS=failed reason=missing-package-readiness-result" >&2
        exit 1
    fi
else
    echo "(LazyBuddy): $load_check" >&2
    echo "SESSIONSTART_READINESS=failed reason=package-readiness-failed" >&2
    exit 1
fi

# Check for project memory
if [ -f "$CWD/workbuddy.md" ]; then
    echo "(LazyBuddy): Project memory found (workbuddy.md)."
else
    echo "(LazyBuddy): ⚠ Project memory (workbuddy.md) missing. Run /lazybuddy:lazy-init-deep or ask to initialize project memory."
fi

# Check for project rules
if [ -d "$CWD/.workbuddy/rules" ] && [ "$(ls -A "$CWD/.workbuddy/rules"/*.md 2>/dev/null)" ]; then
    echo "(LazyBuddy): Project rules loaded."
fi

# Check for active run
RUNS_DIR="$CWD/.lazybuddy/runs"
run_dirs=("$RUNS_DIR"/*/)
if [ -d "${run_dirs[0]}" ]; then
    # Preserve shell glob ordering without starting a Python process per run.
    printf '%s\0' "${run_dirs[@]}" | python3 -c '
import json, os, sys

for raw_dir in sys.stdin.buffer.read().split(b"\0"):
    if not raw_dir:
        continue
    state_file = os.path.join(os.fsdecode(raw_dir), "state.json")
    if not os.path.isfile(state_file):
        continue
    try:
        with open(state_file) as handle:
            state = json.load(handle)
        status = str(state.get("status", "")).replace("\0", "").rstrip("\n")
    except (OSError, ValueError, AttributeError, RecursionError):
        continue
    if status not in ("active", "paused", "created", "planning", "executing", "blocked", "verifying", "reviewing"):
        continue
    plan = str(state.get("plan_name", "")).replace("\0", "").rstrip("\n")
    progress = state.get("progress", {})
    try:
        completed = progress.get("completed_checkboxes", progress.get("completed", 0))
        total = progress.get("total_checkboxes", progress.get("total", 0))
        progress_text = f"{completed}/{total}".replace("\0", "").rstrip("\n")
    except AttributeError:
        progress_text = "?/?"
    print(f"(LazyBuddy): Active run found: {plan} (status: {status}, progress: {progress_text})")
    print("(LazyBuddy): Run /lazybuddy:lazy-start-work or ask to continue the planned work.")
    break
' 2>/dev/null || true
fi

exit 0
