---
name: lazy-debugging
description: "Systematic debugging across any language or binary: crashes, silent failures, wrong responses, stuck processes, memory leaks, async race conditions."
---

# Debugging

Reproduce the symptom through its normal entry point. Capture the input,
environment, expected behavior, and first observable divergence. Reduce
the scenario while it still fails. When a direct observation is blocked,
state which evidence is available and what it establishes.

## Diagnose

- Start with a falsifiable explanation. Compare the smallest useful inputs,
  outputs, logs, or state across the suspected boundary. Consider a different
  plausible cause when the same observation could fit either explanation.
- For a localized issue, investigate directly. Split distinct evidence sources
  when independent work can finish sooner. Give each worker the reproduction,
  scope, distinguishing observation, and artifact destination. Use
  [the collaboration skill](../lazy-collaborate/SKILL.md) for native handoffs
  and larger splits.
- If evidence conflicts or stops improving, ask one independent reviewer for
  a deciding check. Add reviewers only when each can investigate a distinct
  unresolved question. Use the next observation to confirm the mechanism.

## Fix and verify

Repair the narrowest boundary that explains the symptom. Reuse an existing
test or real reproduction before and after the fix. Add a regression test
when existing coverage would miss the failure or the repository requires it.
Check the observed outcome and any affected state. Expand verification when
the risk, changed boundary, failed result, or project requires it. Keep any
explicit independent review or acceptance gate.

Record temporary instrumentation, fixtures, and running processes that this
task creates. Remove only those resources or changes and confirm they stopped
when applicable. Preserve existing edits and evidence needed by the caller.
Report the observed cause, change, and focused verification result. Surface
a concrete blocker when evidence or authorization cannot be obtained.

## Native route

Use the CodeBuddy or WorkBuddy session's native Agent for focused independent work. For an active Team or Workflow, give its lead the diagnostic scopes and let the host own scheduling and handoffs.
