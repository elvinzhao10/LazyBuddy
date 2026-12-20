---
name: lazy-ultrawork
description: "Binding high-precision mode. Tier triage (LIGHT/HEAVY), PIN-RED-GREEN-SURFACE-CLEAN loop, binding reviewer gate, evidence-grade rigor."
---

# Ultrawork

Start with `ULTRAWORK MODE ENABLED!`. Capture the objective, observable
acceptance criteria, and the smallest sufficient verification plan. Keep
a durable checkpoint when the work spans sessions. On resume, read the
current state, changed inputs, and unresolved work first.

## Choose the route

Use LIGHT for clear, reversible work and handle it directly. Use HEAVY for
material risk, uncertain design, coupled changes, or an explicit requirement
for rigorous review. Get required plan approval before dependent changes.
Honor project approvals, permission boundaries, and host model settings.

For independent outcomes, use [lazy-collaborate](../lazy-collaborate/SKILL.md).
Give each worker a distinct outcome, write scope, and evidence requirement.
Share worker, spawn, time, and depth limits across branches. Dispatch ready
work and refill as accepted results unblock it. Batch independent work,
serialize overlap, relay only changed inputs and actionable handoffs, and
keep the owner responsible for integration. A running task or wait timeout
requires status reconciliation before retrying.

Use CodeBuddy background subagents and task IDs when the session exposes
TaskOutput. Use native Teams or Dynamic Workflows for broader work where
available. WorkBuddy and IDE capabilities depend on the active session.

## Verify by risk

- **V0 inspect.** For inert edits, inspect the changed output and use applicable
  static checks.
- **V1 focused.** Exercise the cheapest faithful behavior check. For a
  reproducible regression or when required by the workflow, capture the
  failing case before the fix and rerun it afterwards.
- **V2 integrated.** Check changed boundaries and a representative real
  consumer. Validate the dependency joins that changed.
- **V3 comprehensive.** Run the required integration, security, or release
  checks after the relevant changes are integrated.

Use the same evidence standard for code and other work. Check the actual
deliverable with a test, render, cited source, engineering tolerance,
reconciled data, or observed operational result. Reuse evidence while its
inputs, artifact, environment, and scope still match. Recheck failures,
changed dependencies, and required milestones. Keep findings and evidence
links in the same checkpoint as the outcome.

HEAVY or explicitly required independent review still needs the selected
reviewer's approval. Give the reviewer the outcome, changed artifacts, and
current evidence. Resolve concrete blocking findings and recheck affected
work. Required plan or host gates can demand broader proof.

## Close or resume

Close only with accepted outcomes and required approvals. Release processes,
browsers, sessions, and other test-owned resources. Report unresolved items
and their blockers. Honor the available execution budget and checkpoint when
continuation depends on a real external change. For this mode, stop and report
incomplete work if the 500-iteration cap is reached. Commit only when authorized.
