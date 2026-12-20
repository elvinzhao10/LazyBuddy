from __future__ import annotations

import json
import re
from functools import lru_cache
from pathlib import Path
from typing import Final, NamedTuple


CONTRACT_PATH: Final = (
    Path(__file__).resolve().parent.parent
    / "contracts"
    / "adaptive-harness-contract.v1.json"
)
ALL_STAGES: Final = (
    "understand",
    "plan",
    "implement",
    "debug",
    "verify",
    "review",
    "continue",
)
ALL_RESPONSIBILITIES: Final = (
    "exploration",
    "planning",
    "implementation",
    "debugging",
    "verification",
    "quality-review",
    "security-review",
    "release-review",
    "continuity",
)
ALL_CAPABILITIES: Final = (
    "text-search",
    "structural-search",
    "semantic-navigation",
    "architecture-context",
    "documentation",
    "execution",
    "task-state",
    "outcome-verification",
)
EXPLICIT_WORKFLOWS: Final = (
    ("lazy-init-deep", "assisted"),
    ("lazy-ulw-plan", "planned"),
    ("lazy-start-work", "assisted"),
    ("lazy-review-work", "orchestrated"),
    ("lazy-collaborate", "orchestrated"),
    ("lazy-ulw-loop", "long-horizon"),
    ("lazy-ultrawork", "orchestrated"),
    ("lazy-verifier", "direct"),
)
LEADING_PLAN_ONLY_PATTERN: Final = re.compile(r"^\s*plan[- ]only\s*[:.]", re.I)
READ_ONLY_TASK_LEAD_PATTERN: Final = re.compile(
    r"^\s*(?:(?:can|could|would|will)\s+you\s+|i\s+(?:need|want)\s+you\s+to\s+)?"
    r"(?:please\s+)?(?:draft|summari[sz]e|research|compare|calculate|estimate|reconcile|translate)\b",
    re.I,
)
READ_DOCUMENT_OPERAND_PATTERN: Final = re.compile(
    r"(^|[.!?;:\r\n])[ \t]*(?:please[ \t]+)?(?:read|open)[ \t]+([\x22\x27\x60]?)"
    r"(?:\./)?(?:[A-Za-z0-9_-][A-Za-z0-9._-]*/)*[A-Za-z0-9_-][A-Za-z0-9._-]*"
    r"\.(?:md|txt|csv|tsv|json|ya?ml|pdf)\2(?=$|\s|[,;!?)]|\.(?=\s|$))",
    re.I,
)
BOUNDED_DELIVERABLE_PATTERN: Final = re.compile(
    r"\b(?:summary|notes|brief|memo|email|announcement|supplied|provided|attached|"
    r"security awareness training|(?:one|two|three|four|five|[1-5])\s+bullets?)\b",
    re.I,
)
COMPOUND_OR_BROAD_TASK_PATTERN: Final = re.compile(
    r"[,:;\r\n]|[.!?]\s+\S|\b(?:and|then|but|afterwards?|all|entire|comprehensive|"
    r"exhaustive|organization[- ]wide|production)\b",
    re.I,
)
NEGATED_PUBLICATION_END_PATTERN: Final = re.compile(
    r"(?:,?\s+but\s+|[,;]\s*)(?:do not|don't)\s+(?:publish|deploy|send|release)[.!]?\s*$",
    re.I,
)
LOCAL_RELEASE_DECISION_PATTERN: Final = re.compile(
    r"\bdecision(?:[ \t]+(?:set[ \t]+to|as|is)|[ \t]*:)[ \t]*"
    r"[`\"']?(?:release[`\"']?[ \t]+or[ \t]+[`\"']?hold|"
    r"hold[`\"']?[ \t]+or[ \t]+[`\"']?release)\b[`\"']?",
    re.I,
)
LOCAL_RELEASE_DESCRIPTION_PATTERN: Final = re.compile(
    r"(?:^|(?<=[.!?\r\n]))[ \t]*release[ \t]+requires\b"
    r"|\b(?:release_count|no[ \t]+publication)\b",
    re.I,
)
APPROVAL_PATTERNS: Final = (
    (
        "account-marketplace-or-publish-mutation",
        re.compile(
            r"\bpublish(?:\s+(?:the|these|those|our|my|this))?\s+"
            r"(?:release(?:\s+artifacts?)?|artifacts?|builds?|packages?|plugins?|version)\b|"
            r"\b(?:publish|mutate|change|add)(?:\s+\w+){0,4}\s+"
            r"(?:account|marketplace|external service)\b|"
            r"\b(?:account|marketplace|external service)(?:\s+\w+){0,4}\s+"
            r"(?:publish|mutate|change|add)\b",
            re.I,
        ),
    ),
    ("browser-or-desktop-control", re.compile(
        r"\b(?:control|click|open|automate)\s+(?:the\s+)?(?:browser|desktop)\b|\buse\s+playwright\b", re.I)),
    ("credentials-auth-or-paid-service", re.compile(
        r"\b(?:use|enter|change|rotate|renew|revoke|delete|update|set)\b"
        r"(?:(?!\b(?:use|enter|change|rotate|renew|revoke|delete|update|set)\b)[^.?!;\n])*\b"
        r"(?:credentials?|password|paid service|api key|access token|deploy token|secret)\b|\blog in\b", re.I)),
    ("host-mcp-settings-mutation", re.compile(
        r"\b(?:add|change|edit|modify|configure)\s+(?:(?:an?|the)\s+)?(?:host|mcp|connector|settings?)\b", re.I)),
    ("install-or-download", re.compile(r"\b(?:install|download)\b", re.I)),
    ("persistent-capability", re.compile(r"\b(?:persist|enable permanently|keep installed)\b", re.I)),
    ("remote-data-egress", re.compile(
        r"\b(?:upload|send|export)\s+(?:(?:an?|the|this|that|our|my)\s+)?"
        r"(?:repo(?:sitory)?(?:\s+data)?|source|code|data)\s+(?:to|outside)\b|"
        r"\bgit\s+push\b|\bpush\b(?:\s+(?:the\s+)?(?:changes?|branch|repository|repo|code|source|release|origin|upstream|remote|main|master)\b|\s+[\w.-]+/[\w./-]+)", re.I)),
)
NEGATION_PATTERN: Final = re.compile(
    r"\b(?:do not|don't|never|without)\s+(?:git\s+)?$",
    re.I,
)
DISCUSSION_PATTERN: Final = re.compile(
    r"\b(?:discuss|document|describe|explain|mention|reference|review)\b[^.?!;\n]*\bhow\s+to\s*$",
    re.I,
)
WORKFLOW_NEGATION_PATTERN: Final = re.compile(
    r"\b(?:do\s+not|don't|never|avoid|without|skip|exclude|not)\b",
    re.I,
)
NEGATED_ACTION_PATTERN: Final = re.compile(
    r"\b(?:use|using|run|invoke|start|select|choose|enable|activate|apply|"
    r"follow|execute|load|call|mention|reference|describe|discuss|explain|"
    r"compare|include|recommend|pick)\b",
    re.I,
)
AFFIRMATIVE_WORKFLOW_ACTION_PATTERN: Final = re.compile(
    r"\b(?:use|using|run|invoke|start|select|choose|enable|activate|apply|"
    r"follow|execute)\b",
    re.I,
)
AFFIRMATIVE_NEGATION_PATTERN: Final = re.compile(
    r"\b(?:do\s+not|don't)\s+forget(?:\s+to)?\b|"
    r"\bnever\s+fail\s+to\b|\bwithout\s+fail\b",
    re.I,
)
INCIDENTAL_WORKFLOW_PREFIX: Final = re.compile(
    r"\b(?:describe|discuss|explain|mention|reference|compare|quote|"
    r"document|list)\b(?:\s+[a-z0-9'-]+){0,8}\s*$",
    re.I,
)
INCIDENTAL_WORKFLOW_SUFFIX: Final = re.compile(
    r"\b(?:only\s+)?as\s+(?:an?\s+)?(?:example|mention|reference|quote)\b",
    re.I,
)
WORKFLOW_MENTION_PATTERN: Final = re.compile(
    r"/?(lazy-(?:collaborate|init-deep|review-work|start-work|ultrawork|ulw-loop|ulw-plan|verifier))\b",
    re.I,
)
FENCE_MARKER_PATTERN: Final = re.compile(r"^ {0,3}(`{3,}|~{3,})")
REFERENCE_PREFIX_PATTERN: Final = re.compile(
    r"^\s*(?:>|(?:history|transcript|previous (?:message|turn)|earlier (?:user|assistant))\s*:)",
    re.I,
)
INLINE_WORKFLOW_REFERENCE_PATTERN: Final = re.compile(
    r"`[^`\n]*/?lazy-(?:collaborate|init-deep|review-work|start-work|ultrawork|ulw-loop|ulw-plan|verifier)\b[^`\n]*`",
    re.I,
)
QUOTED_WORKFLOW_REFERENCE_PATTERN: Final = re.compile(
    r"(?:\"[^\"\n]*/?lazy-(?:collaborate|init-deep|review-work|start-work|ultrawork|ulw-loop|ulw-plan|verifier)\b[^\"\n]*\"|'[^'\n]*/?lazy-(?:collaborate|init-deep|review-work|start-work|ultrawork|ulw-loop|ulw-plan|verifier)\b[^'\n]*')",
    re.I,
)
RESPONSIBILITY_ORDER: Final = (
    "exploration",
    "planning",
    "debugging",
    "implementation",
    "verification",
    "quality-review",
    "security-review",
    "release-review",
    "continuity",
)


class PolicySelection(NamedTuple):
    capabilities: list[str]
    explicit_workflow: str | None
    mode: str
    responsibilities: list[str]
    stages: list[str]
    verification_level: str


@lru_cache(maxsize=1)
def _contract() -> dict:
    return json.loads(CONTRACT_PATH.read_text(encoding="utf-8"))


def contract_policy() -> dict:
    return _contract()


def approval_classes(text: str) -> list[str]:
    selected: list[str] = []
    for name, pattern in APPROVAL_PATTERNS:
        for match in pattern.finditer(text):
            prefix = text[max(0, match.start() - 64) : match.start()]
            if NEGATION_PATTERN.search(prefix) is None and DISCUSSION_PATTERN.search(prefix) is None:
                selected.append(name)
                break
    return selected


def _normalise_workflow_context(text: str) -> str:
    return re.sub(r"[^a-z0-9']+", " ", text.lower()).strip()


def _clause_prefix(text: str, end: int) -> str:
    starts = [text.rfind(separator, 0, end) for separator in ".;!?\n"]
    return text[max(starts) + 1 : end]


def _clause_suffix(text: str, start: int) -> str:
    suffix = text[start:]
    return re.split(r"[.;!?\n]", suffix, maxsplit=1)[0]


def _is_negated_workflow(prefix: str) -> bool:
    normalised = _normalise_workflow_context(prefix)
    if AFFIRMATIVE_NEGATION_PATTERN.search(normalised):
        return False
    cue = WORKFLOW_NEGATION_PATTERN.search(normalised)
    if cue is None:
        return False
    return not normalised[cue.end() :].strip() or bool(
        NEGATED_ACTION_PATTERN.search(normalised[cue.end() :])
    )


def _is_incidental_workflow(prefix: str, suffix: str) -> bool:
    return bool(
        INCIDENTAL_WORKFLOW_PREFIX.search(_normalise_workflow_context(prefix))
        or INCIDENTAL_WORKFLOW_SUFFIX.search(_normalise_workflow_context(suffix))
    )


def _is_affirmative_replacement(text: str, mention_start: int) -> bool:
    mentions = list(WORKFLOW_MENTION_PATTERN.finditer(text, 0, mention_start))
    if not mentions:
        return False
    previous = mentions[-1]
    between = text[previous.end() : mention_start]
    if re.search(r"[.;!?\n]", between):
        return False
    return bool(
        AFFIRMATIVE_WORKFLOW_ACTION_PATTERN.search(between)
        and not _is_negated_workflow(between)
    )


def _is_fenced_position(text: str, position: int) -> bool:
    fence: str | None = None
    offset = 0
    for line in text.splitlines(keepends=True):
        marker = FENCE_MARKER_PATTERN.match(line)
        if marker is not None:
            token = marker.group(1)
            if fence is None:
                fence = token
            elif token[0] == fence[0] and len(token) >= len(fence) and line.strip() == token:
                fence = None
        if offset <= position < offset + len(line):
            return fence is not None
        offset += len(line)
    return False


def _is_quoted_position(text: str, start: int, end: int) -> bool:
    line_start = text.rfind("\n", 0, start) + 1
    line_end = text.find("\n", end)
    if line_end == -1:
        line_end = len(text)
    prefix = text[line_start:start]
    suffix = text[end:line_end]
    quote = prefix.rstrip()[-1:]
    return bool(
        REFERENCE_PREFIX_PATTERN.match(text[line_start:line_end])
        or prefix.count("`") % 2
        or quote in {"'", '"'} and suffix.rstrip().endswith(quote)
    )


def is_direct_workflow_mention(text: str, start: int, end: int) -> bool:
    return not _is_fenced_position(text, start) and not _is_quoted_position(text, start, end)


def _masked(text: str) -> str:
    return re.sub(r"[^\n]", " ", text)


def current_action_text(text: str) -> str:
    result: list[str] = []
    fence: str | None = None
    fenced_lines: list[str] = []
    for line in text.splitlines(keepends=True):
        marker = FENCE_MARKER_PATTERN.match(line)
        if fence is not None:
            fenced_lines.append(line)
            if marker is not None:
                token = marker.group(1)
                if token[0] == fence[0] and len(token) >= len(fence) and line.strip() == token:
                    block = "".join(fenced_lines)
                    result.append(_masked(block) if WORKFLOW_MENTION_PATTERN.search(block) else block)
                    fence = None
                    fenced_lines = []
            continue
        if marker is not None:
            fence = marker.group(1)
            fenced_lines = [line]
            continue
        if REFERENCE_PREFIX_PATTERN.match(line) and WORKFLOW_MENTION_PATTERN.search(line):
            result.append(_masked(line))
            continue
        result.append(INLINE_WORKFLOW_REFERENCE_PATTERN.sub(lambda match: _masked(match.group()), line))
    if fenced_lines:
        block = "".join(fenced_lines)
        result.append(_masked(block) if WORKFLOW_MENTION_PATTERN.search(block) else block)
    return QUOTED_WORKFLOW_REFERENCE_PATTERN.sub(lambda match: _masked(match.group()), "".join(result))


def explicit_workflow(text: str) -> tuple[str, str] | None:
    if LEADING_PLAN_ONLY_PATTERN.match(text):
        return "lazy-ulw-plan", "planned"
    modes = dict(EXPLICIT_WORKFLOWS)
    for mention in WORKFLOW_MENTION_PATTERN.finditer(text):
        if not is_direct_workflow_mention(text, mention.start(), mention.end()):
            continue
        prefix = _clause_prefix(text, mention.start())
        suffix = _clause_suffix(text, mention.end())
        negated = _is_negated_workflow(prefix)
        if (
            (negated and not _is_affirmative_replacement(text, mention.start()))
            or _is_incidental_workflow(prefix, suffix)
        ):
            continue
        workflow = mention.group(1).lower()
        return workflow, modes[workflow]
    return None


def _context_workflow(context: dict) -> tuple[str, str] | None:
    named = context.get("named_workflow")
    if isinstance(named, str):
        for workflow, mode in EXPLICIT_WORKFLOWS:
            if named == workflow:
                return workflow, mode
    workflow_class = context.get("named_workflow_class")
    signals = context.get("signals")
    explicitly_named = (
        context.get("authoritative_instruction") is True
        or isinstance(signals, dict)
        and signals.get("explicit_user_workflow") is True
    )
    if explicitly_named and workflow_class == "plan-only":
        return "lazy-ulw-plan", "planned"
    return None


def _has_bounded_read_only_deliverable(text: str) -> bool:
    if not READ_ONLY_TASK_LEAD_PATTERN.match(text):
        return False
    task = NEGATED_PUBLICATION_END_PATTERN.sub("", text.strip())
    return bool(
        BOUNDED_DELIVERABLE_PATTERN.search(task)
        and not COMPOUND_OR_BROAD_TASK_PATTERN.search(task)
    )


def _risk_signals(text: str, context: dict) -> tuple[bool, bool, bool]:
    raw_signals = context.get("risk_signals")
    signals = raw_signals if isinstance(raw_signals, list) else []
    combined = " ".join(str(signal) for signal in signals)
    textual_risk = (
        "" if _has_bounded_read_only_deliverable(text)
        else READ_DOCUMENT_OPERAND_PATTERN.sub(r"\1 ", text)
    )
    risk_text = f"{textual_risk} {combined}"
    security = bool(re.search(r"security|authorization|permission", risk_text, re.I))
    release_text, local_decisions = LOCAL_RELEASE_DECISION_PATTERN.subn(" ", textual_risk)
    release_risk = risk_text
    if local_decisions:
        release_text = LOCAL_RELEASE_DESCRIPTION_PATTERN.sub(" ", release_text)
        release_risk = f"{release_text} {combined}"
    release = bool(re.search(r"release|publication|publish|deploy|version bump", release_risk, re.I))
    workstreams = context.get("independent_workstreams")
    multiple = isinstance(workstreams, list) and len(workstreams) >= 2
    return security, release, multiple


def _selected_mode(text: str, context: dict) -> tuple[str, str | None]:
    explicit = explicit_workflow(text) or _context_workflow(context)
    if explicit is not None:
        return explicit[1], explicit[0]
    signals = context.get("signals")
    if isinstance(signals, dict) and signals.get("verification_failure") is True:
        return "assisted", None
    if (
        context.get("session_scope") == "multi-session"
        or context.get("checkpoint_requirement") == "durable"
        or re.search(r"multi-session|multiple sessions|durable checkpoint|long-horizon|across (?:the )?next (?:week|month)|over (?:the )?next (?:week|month)", text, re.I)
    ):
        return "long-horizon", None
    security, release, multiple = _risk_signals(text, context)
    if security or release or multiple or approval_classes(text):
        return "orchestrated", None
    if context.get("preferred_provider_unavailable") is True:
        return "assisted", None
    if (
        context.get("scope") == "broad"
        or context.get("acceptance_criteria") == "incomplete"
        or re.search(r"\brefactor\b.*\b(?:all|public|validation)\b", text, re.I)
    ):
        return "planned", None
    file_count = context.get("file_count", context.get("file_count_estimate", 0))
    if (
        context.get("scope") in ("bounded", "cross-file")
        or context.get("repository_familiarity") == "unfamiliar"
        or re.search(r"\binvestigate why\b", text, re.I)
        or isinstance(file_count, int) and 2 <= file_count <= 5
    ):
        return "assisted", None
    return "direct", None


def select_policy(text: str, context: dict) -> PolicySelection:
    mode, selected_workflow = _selected_mode(text, context)
    stale_material = context.get("stale_material", context.get("material_change"))
    if (
        selected_workflow is None
        and isinstance(stale_material, list)
        and stale_material
        and mode == "direct"
    ):
        mode = "assisted"
        selected_workflow = None
    config = _contract()["modes"][mode]
    stages = list(config["stages"])
    responsibilities = list(config["responsibilities"])
    capabilities = list(config["capabilities"])
    verification_level = config["verification_level"]
    explicit = explicit_workflow(text) or _context_workflow(context)
    plan_only = (
        explicit is not None
        and explicit[0] == "lazy-ulw-plan"
    )
    if plan_only:
        stages = ["understand", "plan"]
        responsibilities = ["exploration", "planning"]
        capabilities = [capability for capability in capabilities if capability != "execution"]
        verification_level = "targeted"
    security, release, multiple = _risk_signals(text, context)
    if (
        mode == "orchestrated" and not plan_only
        and (selected_workflow == "lazy-collaborate" or (multiple and selected_workflow is None))
        and not security and not release and not approval_classes(text)
        and not context.get("risk_signals") and not context.get("scope_signals")
        and context.get("current_risk") not in ("material", "high")
        and context.get("currentRisk") not in ("material", "high")
        and not re.search(r"destructive|material-user-impact|independent review", text, re.I)
    ):
        stages.remove("review")
        responsibilities.remove("quality-review")
        verification_level = "standard"
    if mode == "orchestrated":
        review_responsibilities = []
        if security:
            review_responsibilities.append("security-review")
        if release:
            review_responsibilities.append("release-review")
        selected = set(responsibilities + review_responsibilities)
        responsibilities = [
            responsibility
            for responsibility in RESPONSIBILITY_ORDER
            if responsibility in selected
        ]
    else:
        selected = set(responsibilities)
        responsibilities = [
            responsibility
            for responsibility in RESPONSIBILITY_ORDER
            if responsibility in selected
        ]
    return PolicySelection(
        capabilities=capabilities,
        explicit_workflow=selected_workflow,
        mode=mode,
        responsibilities=responsibilities,
        stages=stages,
        verification_level=verification_level,
    )


def escalation_history(context: dict) -> list[dict]:
    signals = context.get("signals")
    if not isinstance(signals, dict) or signals.get("verification_failure") is not True:
        return []
    history = [
        {
            "fromMode": "direct",
            "sequence": 1,
            "stageAdded": "debug",
            "toMode": "direct",
            "trigger": "verification-failure",
        }
    ]
    if context.get("scope_revealed_broader") is True:
        history.append(
            {
                "fromMode": "direct",
                "sequence": 2,
                "stageAdded": "understand",
                "toMode": "assisted",
                "trigger": "broader-scope-revealed",
            }
        )
    return history
