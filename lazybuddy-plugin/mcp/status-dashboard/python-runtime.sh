#!/usr/bin/env bash

dashboard_python() {
  local candidate resolved
  local candidates=(python3 python3.14 python3.13 python3.12 python3.11 python3.10)
  if [ -n "${LAZYBUDDY_PYTHON:-}" ]; then candidates=("$LAZYBUDDY_PYTHON"); fi
  for candidate in "${candidates[@]}"; do
    if resolved=$("$candidate" -B -c 'import sys; from pathlib import Path; assert sys.version_info >= (3, 10); print(Path(sys.executable).absolute().as_posix())' 2>/dev/null); then
      case "$resolved" in
        /*|[A-Za-z]:/*) [ -x "$resolved" ] && { printf '%s\n' "$resolved"; return 0; } ;;
      esac
    fi
  done
  return 1
}

DASHBOARD_PYTHON=$(dashboard_python) || die "Python 3.10+ is required; set LAZYBUDDY_PYTHON to a compatible interpreter"
python3() { "$DASHBOARD_PYTHON" "$@"; }
