#!/usr/bin/env python3
"""Treat legacy hook text as data and record advisory events transactionally."""
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
from datetime import datetime, timezone

from state_transaction import TransactionError, checked_target, locked, recover_locked
from run_controller import read_object, save, timestamp


def record_worker(root: Path, event: str, payload: dict) -> None:
    if not root.is_dir() or root.is_symlink():
        return
    fields = {
        "session_id": payload.get("session_id"),
        "agent_id": payload.get("agent_id"),
        "agent_type": payload.get("agent_type") or payload.get("agent_type_name"),
    }
    if any(not isinstance(value, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._:@/+-]{0,159}", value)
           or re.fullmatch(r"sk-[A-Za-z0-9_-]{20,}", value) for value in fields.values()):
        return
    record = {
        "event": event,
        **fields,
        "completion_authority": False,
        "occurred_at": datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
    }
    directory = os.open(root, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        flags = os.O_WRONLY | os.O_CREAT | os.O_APPEND | os.O_NOFOLLOW | os.O_NONBLOCK
        fd = os.open("native-subagent-events.jsonl", flags, 0o600, dir_fd=directory)
        try:
            info = os.fstat(fd)
            if stat.S_ISREG(info.st_mode) and info.st_nlink == 1:
                os.write(fd, (json.dumps(record) + "\n").encode())
        finally:
            os.close(fd)
    finally:
        os.close(directory)


def main() -> None:
    event, product = sys.argv[1:]
    limit = 1048576 if event == "subagent_stop" else 65536
    raw = sys.stdin.buffer.read(limit + 1)
    if len(raw) > limit:
        raise ValueError("hook payload too large")
    payload = json.loads(raw)
    if not isinstance(payload, dict):
        raise ValueError("hook payload must be an object")
    cwd = payload.get("cwd") or os.getcwd()
    if not isinstance(cwd, str):
        raise ValueError("cwd must be a string")
    root = Path(cwd).resolve() / (".lazy" + product)
    if event in ("subagent_start", "subagent_stop"):
        try:
            record_worker(root, "SubagentStart" if event == "subagent_start" else "SubagentStop", payload)
        except OSError:
            pass  # Advisory logging must not suppress the existing run ledger.
        if event == "subagent_stop":
            return
    runs = root / "runs"
    if root.is_symlink() or runs.is_symlink() or not runs.is_dir():
        return
    values = {key: payload[key] for key in ("task_id", "agent_id", "agent_type", "agent_type_name")
              if isinstance(payload.get(key), str)}
    subject = payload.get("task_subject", payload.get("subject", ""))
    if isinstance(subject, str):
        values["subject"] = subject[:200]
    if not values.get("task_id") and event.startswith("task_"):
        return
    for directory in sorted(runs.iterdir()):
        if directory.is_symlink() or not directory.is_dir():
            continue
        with locked(directory):
            recover_locked(directory)
            state = read_object(checked_target(directory, "state.json"))
            if state.get("status") not in ("active", "paused", "created", "planning", "executing", "blocked", "verifying", "reviewing"):
                continue
        script = Path(__file__).with_name("state-transaction.py")
        subprocess.run([sys.executable, str(script), "append-event", str(directory), directory.name,
                        event, json.dumps(values), timestamp()], check=True, capture_output=True)
        if event == "task_completed":
            with locked(directory):
                recover_locked(directory)
                state = read_object(checked_target(directory, "state.json"))
                tasks = state.get("tasks", [])
                progress = state.setdefault("progress", {})
                if not isinstance(tasks, list) or not isinstance(progress, dict):
                    raise ValueError("invalid task progress")
                progress["completed_checkboxes"] = sum(task.get("status") == "done" for task in tasks if isinstance(task, dict))
                progress["last_completed"] = values["task_id"]
                save(directory, state, "hook_task_progress")
        return


if __name__ == "__main__":
    try:
        main()
    except (TransactionError, OSError, ValueError, TypeError, subprocess.SubprocessError) as error:
        print(f"advisory hook deferred: {error}", file=sys.stderr)
