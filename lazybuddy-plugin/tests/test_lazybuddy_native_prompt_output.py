from __future__ import annotations

import json
import os
import shlex
import subprocess
from importlib import import_module
from pathlib import Path

import pytest


PLUGIN = Path(__file__).resolve().parent.parent
HOOK = PLUGIN / "scripts/hooks/user-prompt-submit.sh"


def _native_command() -> list[str]:
    configuration = json.loads((PLUGIN / "hooks/hooks.json").read_text())
    command = configuration["hooks"]["UserPromptSubmit"][0]["hooks"][0]["command"]
    return shlex.split(command.replace("${CODEBUDDY_PLUGIN_ROOT}", str(PLUGIN)))


@pytest.mark.parametrize("prompt", ["Fix the local typo.", "Publish the release.", "Fix sk-" + "X" * 24])
def test_native_prompt_hook_delivers_compact_advisory_context(tmp_path: Path, prompt: str) -> None:
    # Given: a native event without an observed host binding.
    payload = {"hook_event_name": "UserPromptSubmit", "cwd": str(tmp_path), "prompt": prompt}

    # When: CodeBuddy invokes the host-specific shell entrypoint.
    result = subprocess.run(
        _native_command(), input=json.dumps(payload),
        text=True, capture_output=True, check=False,
        env={**os.environ, "CODEBUDDY_PLUGIN_ROOT": str(PLUGIN), "PYTHONDONTWRITEBYTECODE": "1"},
    )

    # Then: the native consumer receives advisory context, without dispatch or private inputs.
    assert result.returncode == 0, result.stderr
    output = json.loads(result.stdout)
    assert output["continue"] is True
    assert output["hookSpecificOutput"]["hookEventName"] == "UserPromptSubmit"
    context = output["hookSpecificOutput"]["additionalContext"]
    assert isinstance(context, str)
    assert "lazy-ulw" not in context
    assert prompt not in result.stdout
    assert str(tmp_path) not in result.stdout
    assert len(result.stdout.encode()) < 1200
    assert set(output) == {"continue", "hookSpecificOutput"}


@pytest.mark.parametrize("payload", [
    {"hook_event_name": "UserPromptSubmit"},
    {"hook_event_name": "UserPromptSubmit", "prompt": "fix", "cwd": "/missing-buddy-project"},
])
def test_native_malformed_input_remains_advisory(payload: dict[str, str]) -> None:
    # Given: an event that cannot produce a valid directive.
    # When: the native entrypoint receives malformed input.
    result = subprocess.run(
        ["bash", str(HOOK)], input=json.dumps(payload),
        text=True, capture_output=True, check=False,
        env={key: value for key, value in os.environ.items() if key != "CWD"},
    )

    # Then: host processing continues with a compact diagnostic and no workflow.
    assert result.returncode == 0
    output = json.loads(result.stdout)
    assert output["continue"] is True
    assert output["hookSpecificOutput"]["additionalContext"] == ""


@pytest.mark.parametrize(("dispatch", "required", "presents"), [
    ("presented-to-host", [], True),
    ("selected:host-unobserved", [], False),
    ("blocked:approval-required", ["publish"], False),
    ("presented-to-host", ["publish"], False),
])
def test_formatter_presents_only_approved_host_workflows(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str],
    dispatch: str, required: list[str], presents: bool,
) -> None:
    # Given: a decision with both selectable and runtime surfaces plus private diagnostics.
    monkeypatch.syspath_prepend(str(PLUGIN / "tooling"))
    runtime = import_module("lazybuddy_adaptive_runtime")
    directive = {
        "dispatched": dispatch,
        "decision": {"approval": {"status": "required" if required else "not-required", "requiredClasses": required}},
        "runtime": {"workflowSurfaces": ["lazy-ultrawork"]},
        "selection": {"workflowSurfaces": ["lazy-ulw-plan"]},
        "snapshot": {"artifact": "/private/hidden-artifact", "prompt": "HIDDEN_INPUT"},
    }

    # When: the host formatter projects the internal decision.
    runtime.emit_prompt_directive(directive, native=True)

    # Then: only a host-presented, ungated runtime surface can reach model context.
    output = json.loads(capsys.readouterr().out)
    context = output["hookSpecificOutput"]["additionalContext"]
    assert output["continue"] is True
    assert ("lazy-ultrawork" in context) is presents
    assert "lazy-ulw-plan" not in context
    assert "/private/hidden-artifact" not in context
    assert "HIDDEN_INPUT" not in context
    if required:
        assert context


def test_native_idle_prompt_stays_silent(tmp_path: Path) -> None:
    # Given: an ordinary conversation prompt without work intent.
    payload = {"hook_event_name": "UserPromptSubmit", "cwd": str(tmp_path), "prompt": "hello"}
    # When: the declared hook processes the event.
    result = subprocess.run(_native_command(), input=json.dumps(payload), text=True, capture_output=True, check=False)
    # Then: it adds no workflow context.
    assert result.returncode == 0
    assert result.stdout == ""


def test_direct_diagnostic_preserves_native_payload_details(tmp_path: Path) -> None:
    # Given: the same native payload supplied to the diagnostic CLI without --hook.
    payload = {"hook_event_name": "UserPromptSubmit", "cwd": str(tmp_path), "prompt": "Fix the typo."}
    # When: the runtime is called directly.
    result = subprocess.run(
        ["python3", str(PLUGIN / "tooling/lazybuddy_adaptive_runtime.py")],
        input=json.dumps(payload), text=True, capture_output=True, check=False,
    )
    # Then: the internal diagnostic contract remains available.
    assert result.returncode == 0, result.stderr
    diagnostic = json.loads(result.stdout)
    assert diagnostic["kind"] == "lazybuddy-adaptive-directive"
    assert "decision" in diagnostic
    assert "hookSpecificOutput" not in diagnostic


def test_native_stale_continuation_keeps_host_processing_advisory(tmp_path: Path) -> None:
    # Given: a native continuation lacking the required freshness binding.
    payload = {
        "hook_event_name": "UserPromptSubmit", "cwd": str(tmp_path),
        "prompt": "Resume the bounded task.", "runtime_freshness": {},
    }
    # When: the declared hook rejects the continuation internally.
    result = subprocess.run(_native_command(), input=json.dumps(payload), text=True, capture_output=True, check=False)
    # Then: it neither blocks the user's prompt nor advises a workflow from stale state.
    assert result.returncode == 0, result.stderr
    output = json.loads(result.stdout)
    assert output["continue"] is True
    assert output["hookSpecificOutput"]["additionalContext"] == ""
    assert "runtimeFreshness" not in output
