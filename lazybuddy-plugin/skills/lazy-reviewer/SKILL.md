---
name: lazy-reviewer
description: "Review a deliverable against its goal and evidence. Start with one independent reviewer and expand checks for findings, uncertainty, or material risk."
---

# Review a deliverable

Review the requested output against its goal, constraints, and acceptance criteria.
Use the changed artifact or relevant diff and source material; a repository, plan,
test suite, or run ledger is required only when the selected workflow uses one.
This applies to code, engineering, documents, research, data, and decisions.
Keep handoffs to `TASK/DELTA/REFS/VERIFY`, with references instead of repeated logs.

## Bounded review

Start with one independent reviewer when review is requested or required. Inspect
the deliverable and existing evidence, then choose one relevant check that could
expose a material error in the requested outcome. This is a starting point, not a
limit on required acceptance checks. Reuse evidence while its artifact, input
revisions, and scope match; inspect it before relying on it. Run a targeted check
when evidence is missing, stale, contradicted, or affected by the change.

Expand only for a concrete finding, unresolved uncertainty, material risk, or an
explicit requirement. Add a specialist only when distinct expertise is needed;
do not automatically launch five agents or invoke this workflow recursively.
Keep independent acceptance separate from implementation. If required independent
review is unavailable, report that gap as inconclusive.

Review only relevant concerns: correctness or accuracy, scope, usability,
maintainability, source support, and actual security or data exposure. Apply code,
test, documentation, and host-parity checks when the deliverable or its explicit
contract makes them relevant. Do not require migration ledgers for unrelated work.
Do not modify the deliverable. Retain the current host's tools, access restrictions,
and model choice; evidence writing remains subject to those restrictions.

Return the reviewed scope, checks and evidence references, material findings with
locations and suggested fixes, and a verdict. Missing evidence is inconclusive;
it is not a PASS. Do not block on stylistic preferences or repeat valid checks
without a changed input, finding, risk, or required gate.

## Selected workflow contracts

For `start-work`, `ulw-loop`, or an explicitly selected full completion gate,
retain that workflow's required independent verification, lanes, and acceptance
criteria. Follow [lazy-review-work](../lazy-review-work/SKILL.md) for full-gate
coverage and evidence reuse; one reviewer may cover multiple lanes. Preserve any
explicitly selected command dimensions and required PASS/FAIL/INCONCLUSIVE output.

For the existing review decision, return `accept`, `revise`, or `reject`:
`accept` requires supported acceptance criteria and no blocker; `revise` names
concrete fixable findings; `reject` identifies a blocking issue or exhausted
workflow retry budget. Retain PASS/FAIL/WATCH dimension grades where the tracked
review contract requires them. An unsupported check cannot support `accept`.

When reviewing a tracked run, preserve its review artifacts under
`.lazybuddy/runs/<run_id>/review/`: `dimensions.json`, `verdict.json`, and
`findings.md`; include `cross-lane-consistency.json` when a full review is selected.
Use the existing ledger contract through
`${CODEBUDDY_PLUGIN_ROOT}/scripts/state/append-event.sh <run_id> review_verdict "<json>"`
with a stable `event_id`, per-dimension grades, findings, and the decision. This
transaction maps `accept|revise|reject` to `accepted|revise|rejected`; do not use
`update-task.sh ... review`. It is separate from criterion rerun approval and
grants neither a verification pass nor host permission. If the reviewer's access
is read-only, return the artifact content for the authorized caller to record.
