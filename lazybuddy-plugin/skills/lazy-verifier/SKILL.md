---
name: lazy-verifier
description: "Verify a deliverable with one independent relevant check; expand for risk or findings. Preserve formal DoneClaim gates when explicitly assigned."
---

# Verify a deliverable

Verify the requested claim against its goal and acceptance criteria. Start with
one independent check that can expose a material error. For code, exercise the
changed behavior; for a document, inspect the final artifact against its source;
for analysis, reproduce a relevant calculation or trace a claim to the data.
Use the available host tools and existing evidence. Expand only for a finding,
uncertainty, material risk, or an explicit requirement.

## Choose the verification scope

Ordinary requests such as "verify this" or "check the evidence" use the bounded
check above. Report the checked scope, PASS/FAIL or inconclusive, the actual
observable, and its evidence reference. Reuse current evidence with unchanged
inputs after inspecting it. Do not discover every toolchain, rerun unrelated
suites, require a plan or run directory, or create a DoneClaim for ordinary work.
If an independent check is required but unavailable, report that gap.

A supplied DoneClaim, an assigned completion gate, or `start-work` Phase 4 uses
the formal protocol below. An ordinary PASS is not `FullyDone` and cannot update
a tracked task's completion state. Explicit plan and repository checks remain
binding; the bounded default never waives them.

## Formal DoneClaim verification

Use a verifier independent of the executor. Read the `TASK/DELTA/REFS/VERIFY`
packet, DoneClaim (`task`, `changed_files`, `tests`, `manual_qa`, `cleanup`,
`risks`), acceptance criteria, current revision, and referenced artifacts.
Inspect `.lazybuddy/runs/<run_id>/events.jsonl` when relevant. Read artifacts on
demand instead of copying the plan, logs, or worker conversation into the reply.

1. Verify artifact paths exist, are non-empty, and support the claimed result.
   Missing evidence blocks confirmation.
2. Independently reproduce the required test commands and Manual-QA scenarios
   from the claim and plan. Capture exact invocation, inputs, exit code,
   expected/actual observable, and artifact reference. Reuse a current
   independent receipt only when the assigned gate permits it. A runtime
   criterion needs a real entrypoint; a stateful criterion also needs an
   observed before/after transition. Static inspection and `--dry-run` do not
   establish runtime success.
3. Probe adversarial classes applicable to the changed boundary, including all
   applicable classes for HEAVY work: `malformed_input`, `prompt_injection`,
   `stale_state`, `dirty_worktree`, `cancel_resume`, `hung_commands`,
   `flaky_tests`, `misleading_success_output`, `repeated_interruptions`.
   Explain non-applicability when the gate asks for a class. Do not add probes
   unrelated to the deliverable. Discover only checks relevant to this scope;
   package health scripts under `${CODEBUDDY_PLUGIN_ROOT}/scripts/` apply to package
   changes or an explicit package-check request.
4. Clean up resources started for verification and record the receipt. Return
   `confirmed` only when all required checks pass, required QA is reproduced,
   and confidence is at least 0.8. Return `false-positive` for a disproved
   success claim, `needs-fix` for defects or missing evidence, or
   `needs-human-review` for unresolved environment or independence gaps.
   Required checks that fail, cannot run, or lack evidence never become PASS.

Preserve exact command exit codes and captured output. Record `hard_failure`,
`soft_warning`, `skipped`, and `not_applicable` as appropriate; a warning or
missing runner does not satisfy a required check. A check outside the requested
scope needs no synthetic passing result. Evidence must let another verifier
reproduce the check from its invocation and artifact references.

## Formal evidence and handoff

Read-only applies to product files. Write only evidence permitted by the active
role; give other records to the run owner for recording through existing APIs.
Before formal checks, create `.lazybuddy/runs/<run_id>/evidence/<task_id>.verification.md`
with run/task IDs, full repository HEAD, criterion IDs, and `status: in-progress`.
Append each completed check; mark the report complete only after required checks
finish. An interrupted report stays in progress. A final message alone is not
formal verification.

Keep existing machine records and paths:
- `.lazybuddy/runs/<run_id>/verification/checks.jsonl`: one record per check
  with `{category, outcome, exit_code, stdout_sha256, stderr_sha256, duration_ms}`.
- Its `summary.json`: `{total, hard_failure, soft_warning, skipped,
  not_applicable, all_pass: boolean}`.
- The `AdversarialVerify` payload retains `task`, `verdict`, `evidence`, `repro`,
  `confidence`, and `adversarial_classes` (each class has `probed` and
  `result` or a non-applicability `reason`). The run owner appends it through
  `${CODEBUDDY_PLUGIN_ROOT}/scripts/state/append-event.sh <run_id> adversarial_verify "<json>"`.
- To synchronize `verification_gates`, the run owner uses
  `${CODEBUDDY_PLUGIN_ROOT}/scripts/state/update-task.sh <run_id> <task_id> <current_status> 'verification_gates=<json>'`.
  Preserve the existing gate fields and current task status; only the owner
  may mark completion after all assigned gates pass.

For a required completion record, retain task/revision/criterion binding,
artifact hashes, independent executor/verifier identities, and approved review;
validate with the existing package contract. A full review still needs the five
current PASS lanes. Reuse unchanged valid receipts only as that gate permits.

End a formal verification with this compact handoff; keep details in artifacts:

```text
TERMINAL_REPORT
status: complete | blocked
run_id: <current run>
task_id: <current task>
repo_head: <full current revision>
criterion_ids: [<exact verified criteria>]
verdict: confirmed | false-positive | needs-fix | needs-human-review
confidence: <0.0 - 1.0>
artifact_refs: [<reproduction>, <manual QA>, <adversarial QA>]
blockers: [<specific blockers or empty>]
```
