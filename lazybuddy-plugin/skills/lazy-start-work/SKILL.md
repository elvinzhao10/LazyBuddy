---
name: lazy-start-work
description: "Execute or resume an approved work plan using the lightest route that preserves its verification and approval requirements."
---

# Start work

Open the approved plan and applicable project instructions. Select the named
plan, the relevant active plan, or the only eligible plan in `.lazybuddy/plans/`.
Resolve ambiguity before editing. If no plan exists, use `lazy-ulw-plan` and
wait for its approval. A plan request authorizes planning.

1. **Native workflow or team selected.** Use the active host run. Pass it the
   plan criteria and load `lazy-collaborate` for host-native dispatch, handoffs,
   and cleanup. Use its accepted results as evidence for the linked plan and
   honor any completion contract already bound to that plan.
2. **Formal orchestration required.** Use [the orchestration procedure](references/orchestrated.md)
   for a dedicated orchestrator role, an explicit orchestration request, or
   an existing run with a fixed orchestration or execution-authority contract.
   Preserve its state and completion rules. Keep required approval, worktree,
   and independent review gates in force on every route.
3. **Ordinary plan execution.** Work directly on a bounded outcome when your
   role permits it. Use parallel tools for independent reads. If independent
   outcomes are large enough to benefit from workers, load `lazy-collaborate`
   and dispatch ready scopes with distinct ownership. Release prerequisites
   as results pass acceptance and resume only affected scopes after changes.

A dashboard registration or progress record can use ordinary plan execution.
Reuse the existing plan and evidence identities. When linked to project or run
state, update progress through that surface with one writer and honor its
revision and acceptance rules. Keep child ownership and results with the
parent task, and give workers only their scope and current references.

When a visual helps the user decide or track change, use the linked dashboard
plan as a canvas. Show tradeoffs in a decision, compare metrics with units in
a table, put dated milestones on a timeline, or diagram dependencies with a
workflow. Link registered sources as evidence and show verified progress in
a checklist. Use the native visualization tool to save one titled widget through the registered plan when available.
Read the package’s `shared/dashboard/VISUALIZATIONS.md` only when authoring
widgets. If unavailable, use a short Markdown summary.

Choose the smallest check that proves each criterion. Inspect static outputs,
exercise the normal entry point for runtime behavior, and capture before/after
state for transitions. Reuse evidence while its inputs remain current. Add
focused integration checks or independent review where the risk or plan calls
for them. Report artifact references and keep unresolved criteria open. Close
task-owned apps and services when no remaining work needs them.
