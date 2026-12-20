#!/usr/bin/env bash
set -euo pipefail

PLUGIN_ROOT="${CODEBUDDY_PLUGIN_ROOT:-$(cd -P -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd -P)}"

exec python3 "$PLUGIN_ROOT/tooling/lazybuddy_adaptive_runtime.py" --hook
