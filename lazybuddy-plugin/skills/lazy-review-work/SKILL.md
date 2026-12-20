---
name: lazy-review-work
description: "Review a completed deliverable against its goal and evidence. Start with one independent reviewer and add specialists for material risks."
---

# Review work

Review the requested deliverable and acceptance criteria. Use the current diff
or artifact revision, the relevant constraints, and links to existing evidence.
For documents or analysis, use the source material and the exported deliverable.
Keep the review packet to `TASK/DELTA/REFS/VERIFY`. Give the reviewer links to the
plan, changes, and receipts so it can inspect them on demand.

## Assign review

Use the WorkBuddy or CodeBuddy Agent tool when available. Start with one reviewer independent of the implementer.
Assign the relevant checks directly. The reviewer reports findings without
invoking this workflow again. Reuse valid evidence and run only targeted checks
needed to evaluate the changed behavior or the artifact. If independent review
is required and unavailable, report the gap as inconclusive.

Add a specialist for an explicit requirement or a distinct risk that needs
separate expertise, such as access control, data integrity, or a critical
deployment. Give each specialist only its scope and run independent checks in
parallel when useful. If a result is missing, follow up once when useful, then
report the unresolved check as inconclusive.

## Evaluate the result

For bounded review, cover the checks relevant to the requested deliverable.
When the completion gate requires its five evidence lanes, record a separate
verdict with supporting evidence for each in this order.

| Lane | Evidence to inspect |
| --- | --- |
| Goal | Acceptance criteria, scope, and constraints |
| QA | Real entry or final artifact, plus relevant failure or state transitions |
| Quality | Correctness and maintainability, or accuracy and usability of the artifact |
| Security | Permissions, sensitive data, and the actual exposure of the changes |
| Context | Relevant source material, dependencies, and decisions |

One independent reviewer can return multiple lane verdicts. Retain current PASS
receipts whose inputs are unchanged. Reassess failed, missing, stale, or
input-affected lanes. Bind new evidence to the current task, revision, and
criterion IDs when the run uses a completion record. A PASS requires concrete
support, including a reasoned scope check when a concern does not apply. Missing
evidence and acknowledgements are inconclusive. A full gate passes when all five
lanes have current PASS evidence. Any blocking finding fails the review.

Return the reviewed scope, verdicts, blocking findings with locations and fixes,
and evidence references. Redact credentials and personal data. For a tracked run, write the report to `.lazybuddy/runs/<run_id>/evidence/review-report.md`. Validate the completion record with the package contract when the gate requires it.
