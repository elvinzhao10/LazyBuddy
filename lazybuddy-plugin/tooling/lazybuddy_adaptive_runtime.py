#!/usr/bin/env python3
from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path
from collections.abc import Mapping
from typing import TYPE_CHECKING, Final, NamedTuple

from lazybuddy_adaptive_policy import READ_ONLY_TASK_LEAD_PATTERN


if TYPE_CHECKING:
    JsonValue = str | int | float | bool | None | list["JsonValue"] | dict[str, "JsonValue"]


ACTION_PATTERN: Final = re.compile(
    r"\b(?:add|analyze|audit|build|change|configure|correct|create|debug|deploy|diagnose|export|fix|implement|install|investigate|migrate|plan|publish|refactor|release|remove|rename|resume|review|send|setup|simplify|streamline|test|update|upload|use|validate)\b|"
    r"/?lazy-(?:collaborate|init-deep|review-work|start-work|ultrawork|ulw-loop|ulw-plan|verifier)\b",
    re.I,
)
SECRET_PATTERN: Final = re.compile(
    r"sk-[A-Za-z0-9]{20,}|Bearer [A-Za-z0-9._/+=]{20,}|gh[pousr]_[A-Za-z0-9]{20,}"
)
MAX_HOOK_INPUT_BYTES: Final = 1024 * 1024
PROMPT_REDACTION_NOTICE: Final = (
    "[LazyBuddy WARNING] Your prompt may contain a secret (API key, token, or "
    "credential). Consider redacting it before sending."
)
SYSTEM_TEMP_ALIASES: Final[tuple[tuple[str, str], ...]] = (
    ("/var", "/private/var"),
    ("/tmp", "/private/tmp"),
)


class HookInput(NamedTuple):
    context: dict
    continuation_requested: bool
    host: dict
    project_root: Path
    prompt: str
    session_id: str | None


MATERIAL_FINGERPRINTS: Final = (
    "host",
    "profile",
    "probe",
    "binary",
    "session",
    "worktree",
    "mcp",
    "generated_asset",
    "marketplace",
)
STORED_FINGERPRINTS: Final = (*MATERIAL_FINGERPRINTS, "root", "revision")
BINDING_FIELDS: Final = {"session_id", "host", "worktree", "fingerprints"}
SHA256_PATTERN: Final = re.compile(r"^sha256:[0-9a-f]{64}$")


def _canonical_context(raw_context: dict) -> dict:
    context: dict = {}
    allowed_values = {
        "acceptance_criteria": {"incomplete"},
        "checkpoint_requirement": {"durable"},
        "current_risk": {"material", "high"},
        "currentRisk": {"material", "high"},
        "repository_familiarity": {"unfamiliar"},
        "scope": {"bounded", "broad", "cross-file"},
        "session_scope": {"multi-session"},
    }
    for field, allowed in allowed_values.items():
        value = raw_context.get(field)
        if isinstance(value, str) and value in allowed:
            context[field] = value
    file_count = raw_context.get("file_count")
    if isinstance(file_count, int) and not isinstance(file_count, bool) and 2 <= file_count <= 5:
        context["file_count"] = file_count
    for field in (
        "preferred_provider_unavailable",
        "repeated_failure_after_bound",
        "scope_revealed_broader",
    ):
        if raw_context.get(field) is True:
            context[field] = True
    signals = raw_context.get("signals")
    if isinstance(signals, dict):
        selected_signals = {
            field: True
            for field in ("repeated_failure_after_bound", "verification_failure")
            if signals.get(field) is True
        }
        if selected_signals:
            context["signals"] = selected_signals
    workstreams = raw_context.get("independent_workstreams")
    if isinstance(workstreams, list) and len(workstreams) >= 2:
        context["independent_workstreams"] = ["workstream-1", "workstream-2"]
    risk_signals = raw_context.get("risk_signals")
    if isinstance(risk_signals, list):
        normalized_risk: list[str] = []
        combined = " ".join(
            value for value in risk_signals if isinstance(value, str)
        )
        if re.search(r"security|authorization|permission", combined, re.I):
            normalized_risk.append("security-sensitive")
        if re.search(r"release|publication|publish|deploy|version bump", combined, re.I):
            normalized_risk.append("release-or-publication")
        if risk_signals:
            context["risk_signals"] = normalized_risk or ["unspecified-risk"]
    if risk_signals and "risk_signals" not in context:
        context["risk_signals"] = ["unspecified-risk"]
    if raw_context.get("scope_signals"):
        context["scope_signals"] = ["supplied-scope-signal"]
    return context


def _blocked(reason: str) -> dict:
    return {
        "dispatched": f"blocked:{reason}",
        "kind": "lazybuddy-adaptive-directive",
        "persistence": f"skipped:{reason}",
    }


def _canonicalize_system_temp_alias(path: Path) -> Path:
    if sys.platform != "darwin":
        return path
    for logical_raw, canonical_raw in SYSTEM_TEMP_ALIASES:
        logical = Path(logical_raw)
        canonical = Path(canonical_raw)
        try:
            relative = path.relative_to(logical)
            if not logical.is_symlink() or logical.resolve(strict=True) != canonical:
                continue
            if any(parent.is_symlink() for parent in (canonical, *canonical.parents)):
                continue
        except (OSError, ValueError):
            continue
        return canonical / relative
    return path


def _parse_input(payload: dict) -> HookInput | None:
    prompt = payload.get("user_prompt") or payload.get("prompt") or payload.get("message")
    cwd = payload.get("cwd") or os.environ.get("CWD")
    context = payload.get("adaptive_context", {})
    host = payload.get("adaptive_host", {})
    if (
        not isinstance(prompt, str)
        or not prompt
        or not isinstance(cwd, str)
        or not isinstance(context, dict)
        or not isinstance(host, dict)
    ):
        return None
    raw_root = Path(cwd)
    try:
        if not raw_root.is_absolute() or ".." in raw_root.parts:
            return None
        safe_root = _canonicalize_system_temp_alias(raw_root)
        if any(path.is_symlink() for path in (safe_root, *safe_root.parents)):
            return None
        project_root = safe_root.resolve(strict=True)
    except OSError:
        return None
    if not project_root.is_dir():
        return None
    return HookInput(
        context=_canonical_context(context),
        continuation_requested=payload.get("continuation_requested") is True,
        host={},
        project_root=project_root,
        prompt=prompt,
        session_id=(
            payload.get("session_id")
            if isinstance(payload.get("session_id"), str)
            and 0 < len(payload["session_id"]) <= 256
            else None
        ),
    )


def _git_timeout() -> float:
    raw_value = os.environ.get("LAZYBUDDY_ADAPTIVE_GIT_TIMEOUT_SECONDS", "2")
    try:
        value = float(raw_value)
    except ValueError:
        return 2.0
    return min(max(value, 0.05), 5.0)


def _host_boundary() -> tuple[dict, bool, str]:
    material = {
        "capabilitiesConfirmed": False,
        "fullPlugin": False,
        "host": "not-observed",
        "reviewResponsibilitiesRequireApproval": False,
    }
    return material, False, "not-observed"


def _runtime_mapping(decision: dict, confirmed: bool, host_name: str, routes: dict) -> dict:
    if confirmed:
        route_key = f"{host_name}_full_plugin"
        selected = routes[route_key]
    else:
        selected = routes["skills_mcp_only_fallback"]
    workflow_surfaces = list(selected["commands"] or selected["skills"])
    explicit = decision.get("explicitWorkflow")
    if isinstance(explicit, str):
        workflow_surfaces = [explicit]
    if decision["approval_required"] or isinstance(
        decision["snapshot"].get("blocker"), dict
    ):
        workflow_surfaces = []
    if not confirmed:
        return {
            "agents": [],
            "degraded": False,
            "hooks": [],
            "host": host_name,
            "hostReadiness": "pending",
            "mcpServers": [],
            "route": "selection-only",
            "workflowSurfaces": [],
        }
    return {
        "agents": list(selected["agents"]),
        "degraded": selected["degraded"],
        "hooks": list(selected["hooks"]),
        "host": host_name,
        "hostReadiness": selected["host_readiness"],
        "mcpServers": list(selected["mcp_servers"]),
        "route": selected["route"],
        "workflowSurfaces": workflow_surfaces,
    }


def _workflow_selection(decision: dict, routes: dict) -> list[str]:
    if decision["approval_required"] or isinstance(
        decision["snapshot"].get("blocker"), dict
    ):
        return []
    explicit = decision.get("explicitWorkflow")
    if isinstance(explicit, str):
        return [explicit]
    return list(routes["skills_mcp_only_fallback"]["skills"])


def _selected_binding_fingerprint(
    state: dict | None,
    session_id: str | None,
    fallback: str,
) -> tuple[str, bool]:
    from lazybuddy_adaptive_fingerprint import canonical_fingerprint

    if state is None:
        return fallback, True
    bindings = state.get("runtime_fingerprints")
    if bindings is None or bindings == []:
        return fallback, True
    if not isinstance(bindings, list) or session_id is None:
        return fallback, False
    selected = next(
        (
            binding
            for binding in bindings
            if isinstance(binding, dict)
            and binding.get("session_id") == session_id
        ),
        None,
    )
    if not isinstance(selected, dict):
        return fallback, False
    if set(selected) != BINDING_FIELDS:
        return fallback, False
    host = selected.get("host")
    worktree = selected.get("worktree")
    if (
        not isinstance(host, str)
        or not host
        or not isinstance(worktree, str)
        or not Path(worktree).is_absolute()
    ):
        return fallback, False
    fingerprints = selected.get("fingerprints")
    if not isinstance(fingerprints, dict) or set(fingerprints) != set(STORED_FINGERPRINTS):
        return fallback, False
    for name in STORED_FINGERPRINTS:
        value = fingerprints.get(name)
        if not isinstance(value, str) or SHA256_PATTERN.fullmatch(value) is None:
            return fallback, False
    material = {name: fingerprints[name] for name in MATERIAL_FINGERPRINTS}
    return canonical_fingerprint(material), True


def _decision_context(
    hook_input: HookInput,
    state: dict | None,
) -> tuple[dict, bool, str, bool]:
    from lazybuddy_adaptive_fingerprint import canonical_fingerprint, revision_fingerprint

    host_material, confirmed, host_name = _host_boundary()
    context = dict(hook_input.context)
    fallback_fingerprint = canonical_fingerprint(host_material)
    host_fingerprint, binding_available = _selected_binding_fingerprint(
        state,
        hook_input.session_id,
        fallback_fingerprint,
    )
    context["host_fingerprint"] = host_fingerprint
    context["scope_fingerprint"] = canonical_fingerprint(
        {
            "acceptanceCriteria": context.get("acceptance_criteria"),
            "checkpointRequirement": context.get("checkpoint_requirement"),
            "decisionsToResolve": context.get("decisions_to_resolve"),
            "fileCount": context.get("file_count"),
            "independentWorkstreams": context.get("independent_workstreams"),
            "projectRoot": str(hook_input.project_root),
            "repositoryFamiliarity": context.get("repository_familiarity"),
            "scope": context.get("scope", "unspecified"),
            "scopeSignals": context.get("scope_signals"),
            "sessionScope": context.get("session_scope"),
        }
    )
    context["revision_fingerprint"] = revision_fingerprint(
        hook_input.project_root,
        timeout_seconds=_git_timeout(),
    ).as_dict()
    return context, confirmed, host_name, binding_available


def build_directive(hook_input: HookInput) -> dict:
    # Idle and malformed prompts leave before loading the decision stack.
    from lazybuddy_adaptive_detector import classify_adaptive_decision
    from lazybuddy_adaptive_explanation import adaptive_explanation_fields
    from lazybuddy_adaptive_fingerprint import request_digest
    from lazybuddy_adaptive_hosts import map_adaptive_decision_to_hosts
    from lazybuddy_adaptive_routing import classify_request_route
    from lazybuddy_adaptive_state import changed_fingerprint_material, persist_snapshot, resolve_active_state

    state_resolution = resolve_active_state(
        hook_input.project_root,
        request_digest(hook_input.prompt),
        hook_input.session_id,
    )
    target = state_resolution.target
    target_state = target.state if target is not None else None
    context, confirmed, host_name, binding_available = _decision_context(
        hook_input,
        target_state,
    )
    decision = classify_adaptive_decision(hook_input.prompt, context)
    snapshot = decision["snapshot"]
    changed_material: list[str] = []
    continuation = "new"
    stale = False
    if target is not None:
        prior = target.state.get("adaptive")
        if isinstance(prior, dict):
            changed_material = changed_fingerprint_material(prior, snapshot)
            if changed_material:
                stale_context = dict(context)
                stale_context["stale_material"] = changed_material
                decision = classify_adaptive_decision(hook_input.prompt, stale_context)
                snapshot = decision["snapshot"]
                continuation = "stale-reclassified"
                stale = True
            else:
                resumed_context = dict(context)
                resumed_context["snapshot"] = prior
                decision = classify_adaptive_decision(hook_input.prompt, resumed_context)
                snapshot = decision["snapshot"]
                if snapshot["decisionId"] == prior.get("decisionId"):
                    continuation = "resumed"
                else:
                    changed_material = ["risk"]
                    continuation = "stale-reclassified"
                    stale = True
    revision = snapshot["revisionFingerprint"]
    routes = map_adaptive_decision_to_hosts(decision)
    runtime = _runtime_mapping(decision, confirmed, host_name, routes)
    route_decision = classify_request_route(hook_input.prompt, hook_supported=confirmed)
    dispatched = "presented-to-host" if confirmed else "selected:host-unobserved"
    if not binding_available:
        dispatched = "blocked:runtime-fingerprint-unavailable"
        persistence = "skipped:runtime-fingerprint-unavailable"
    elif revision["status"] != "available":
        dispatched = "inactive:revision-unavailable"
        persistence = "skipped:revision-unavailable"
    elif state_resolution.status == "unsafe-state-path":
        dispatched = "blocked:unsafe-state-path"
        persistence = "blocked:unsafe-state-path"
    elif decision["approval_required"]:
        dispatched = "blocked:approval-required"
        persistence = "skipped:approval-required"
    elif isinstance(snapshot.get("blocker"), dict):
        dispatched = "blocked:escalation-bound"
        persistence = "skipped:escalation-bound"
    elif stale:
        persistence = "skipped:stale-state-preserved"
    elif target is not None:
        persist_snapshot(target, snapshot)
        persistence = f"persisted:{target.run_id}"
    else:
        persistence = f"skipped:{state_resolution.status}"
    directive = {
        "changedMaterial": changed_material,
        "continuation": continuation,
        "decision": {
            "approval": decision["approval"],
            "explicitWorkflow": decision["explicitWorkflow"],
            "mode": decision["mode"],
            "responsibilities": decision["responsibilities"],
            "stages": decision["stages"],
            "verificationLevel": decision["verification_level"],
        },
        "dispatched": dispatched,
        "executionIntent": route_decision.execution_intent,
        "hookStatus": route_decision.hook_status,
        "kind": "lazybuddy-adaptive-directive",
        "persistence": persistence,
        "route": route_decision.route,
        "runtime": runtime,
        "selection": {"workflowSurfaces": _workflow_selection(decision, routes)},
        "snapshot": snapshot,
    }
    if target is not None:
        directive["explanation"] = adaptive_explanation_fields(snapshot)
    if dispatched == "inactive:revision-unavailable":
        directive["identity"] = {
            "hostFingerprint": snapshot["hostFingerprint"],
            "requestDigest": snapshot["requestDigest"],
            "revisionFingerprint": snapshot["revisionFingerprint"],
            "scopeFingerprint": snapshot["scopeFingerprint"],
        }
        directive["nextAction"] = snapshot["nextAction"]
        directive.pop("explanation", None)
        directive.pop("snapshot")
    if SECRET_PATTERN.search(hook_input.prompt):
        directive["inputWarning"] = "secret-like-content-redacted"
    return directive


def _resume_runtime(payload: dict) -> dict | None:
    freshness = payload.get("runtime_freshness")
    if freshness is None:
        return None
    import subprocess

    entry = Path(__file__).resolve().parent.parent / "scripts/runtime-freshness-entry.js"
    try:
        result = subprocess.run(
            ["node", str(entry), "resume"], input=json.dumps(freshness, separators=(",", ":")),
            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, check=True, encoding="utf-8", timeout=5,
        )
        response = json.loads(result.stdout)
        if isinstance(response, dict):
            return response
    except (OSError, ValueError, subprocess.SubprocessError):
        pass
    return {"status": "blocked", "completion": "blocked", "reason": "malformed-runtime-context"}


def emit_prompt_directive(directive: Mapping[str, JsonValue], *, native: bool) -> None:
    """Adapt native context without changing the diagnostic or approval boundary."""
    if not native:
        print(json.dumps(directive, ensure_ascii=False, separators=(",", ":"), sort_keys=True))
        return
    decision = directive.get("decision")
    decision = decision if isinstance(decision, dict) else {}
    approval = decision.get("approval")
    approval = approval if isinstance(approval, dict) else {}
    runtime = directive.get("runtime")
    runtime = runtime if isinstance(runtime, dict) else {}
    surfaces = runtime.get("workflowSurfaces")
    context = []
    if approval.get("requiredClasses"):
        context.append("LazyBuddy: Obtain explicit approval before taking the gated actions.")
    elif (
        directive.get("dispatched") == "presented-to-host"
        and approval.get("status") == "not-required"
        and approval.get("requiredClasses") == []
        and isinstance(surfaces, list)
        and surfaces
        and all(isinstance(surface, str) for surface in surfaces)
    ):
        context.append("LazyBuddy: Use " + ", ".join(surfaces) + " for this task.")
    if directive.get("inputWarning") == "secret-like-content-redacted":
        context.append(PROMPT_REDACTION_NOTICE)
    print(json.dumps({
        "continue": True,
        "hookSpecificOutput": {
            "hookEventName": "UserPromptSubmit",
            "additionalContext": "\n".join(context),
        },
    }, ensure_ascii=False, separators=(",", ":")))


def main() -> int:
    is_hook = sys.argv[1:] == ["--hook"]
    payload = None
    try:
        if sys.stdin is None:
            raise OSError("stdin unavailable")
        raw_input = sys.stdin.buffer.read(MAX_HOOK_INPUT_BYTES + 1)
    except OSError:
        if is_hook:
            print('{"error":"hook_input_unreadable"}', file=sys.stderr)
    else:
        if len(raw_input) <= MAX_HOOK_INPUT_BYTES:
            try:
                payload = json.loads(raw_input.decode("utf-8"))
            except (ValueError, RecursionError):
                pass
        elif is_hook:
            print(json.dumps({
                "error": "hook_input_too_large", "limit_bytes": MAX_HOOK_INPUT_BYTES,
            }, separators=(",", ":")), file=sys.stderr)
    native = is_hook and isinstance(payload, dict) and payload.get("hook_event_name") == "UserPromptSubmit"
    hook_input = _parse_input(payload) if isinstance(payload, dict) else None
    freshness = _resume_runtime(payload) if is_hook and isinstance(payload, dict) else None
    if freshness is not None and freshness.get("status") != "resumed":
        blocked = "stale-context" if freshness.get("status") == "stale" else "capacity"
        emit_prompt_directive({
            "continuation": "stale-rejected", "dispatched": f"blocked:{blocked}",
            "kind": "lazybuddy-adaptive-directive", "persistence": f"skipped:{blocked}",
            "runtimeFreshness": freshness,
        }, native=native)
        return 0
    if hook_input is None:
        emit_prompt_directive(_blocked("malformed-input"), native=native)
        return 0
    secret_like = SECRET_PATTERN.search(hook_input.prompt) is not None
    if not (
        ACTION_PATTERN.search(hook_input.prompt)
        or READ_ONLY_TASK_LEAD_PATTERN.match(hook_input.prompt)
    ):
        if secret_like:
            if native:
                emit_prompt_directive({"inputWarning": "secret-like-content-redacted"}, native=True)
            else:
                print(PROMPT_REDACTION_NOTICE)
        return 0
    directive = build_directive(hook_input)
    if freshness is not None:
        directive["continuation"] = "resumed"
        directive["runtimeFreshness"] = freshness
    emit_prompt_directive(directive, native=native)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
