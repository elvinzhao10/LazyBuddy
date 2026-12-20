---
name: lazy-collaborate
description: "Coordinate a swarm on work that splits into independent deliverables. Use for explicit team or swarm requests and cross-dependent parallel work that benefits from worker handoffs."
---

# Collaborate on parallel work

Choose direct work, parallel tools, a small split, or a native team/workflow
based on ready outcomes, dependency depth, shared writes, and overhead. Honor
the requested workflow. Give workers the outcome, owned scope, dependencies,
relevant references, and the smallest check that proves their result. Let
them choose methods and repair within scope. Isolate overlapping writes.

1. **Size and refill the team.** Start independent outcomes together and
   expand when distinct work is ready. Group short related checks with an
   owner who has the context. Prioritize prerequisites. On hosts that release
   results only at batch end, keep fast prerequisites out of slow unrelated
   batches. Refill freed slots, split newly independent work, or reduce
   delegation when integration costs dominate.
2. **Delegate within one budget.** Share active-worker, total-spawn, time,
   and depth limits. A branch can work locally or delegate distinct child
   outcomes where the host permits it. The branch owns its join. On flat
   hosts, propose child work for the lead to dispatch. Use host controls
   for scheduling and avoid shell-launching agents to simulate nesting.
3. **Send handoffs to the affected owner.** Use native peer messages when
   exposed to the sender and lead relays otherwise. Peer messaging and
   nesting are separate capabilities. Address the actual consumer once.
   Use its result or artifact as receipt; retry only a missing or rejected
   handoff after native settlement. Share decision-changing updates in this form:

   ```text
   REF: brief.md@v3, scope section
   STATE: region A confirmed, region B unresolved
   NEXT: update the summary for region A
   ```

   Include decision-changing constraints. The lead can join accepted values
   directly when synthesis is trivial. Delegate substantial dependent work;
   pass accepted inputs with literal source IDs and locations; reread only missing or disputed facts.
   Confirm the previous writer stopped before transferring ownership.
4. **Accept current results.** Check artifact identity, input revisions,
   scope, and the focused check and result before releasing dependents.
   Record changing owners, results, and unresolved issues in the existing
   plan or board. On revision, mark only affected consumers and joins stale.
   Resume their owners with the changed inputs and retain independent
   accepted results. A late result for an old revision stays stale.
   For a linked dashboard plan, give one authorized writer the changed
   facts and evidence references. Refresh the user-visible canvas when a
   decision, dependency or verified result changes. Use the native visualization
   tool for a single titled widget when exposed; its saved receipt is sufficient.
5. **Check what matters.** Match the check to the output: behavior for code,
   units and tolerances for engineering, source support for research, brief
   and rendering for writing, totals and unmatched IDs for reconciliation,
   or state and handoff for operations. For calculations or builds, include a boundary case derived from the brief, independent of the implementation. Record provenance. Add
   wider checks when required by the project, a disputed fact, a failure,
   material risk, or a release milestone. Give each routine result one
   useful acceptance check without assigning an automatic reviewer.
6. **Close or resume cleanly.** Stop dispatch at acceptance or the shared
   limit and report outstanding work. Wait on native events; a timeout,
   acknowledgment, or appearing file does not establish completion.
   After restart verify retained results and native worker state before
   retrying side effects. Close task-owned workers, sessions, and apps.

## Native route

- **CodeBuddy Dynamic Workflow.** For wide repeatable waves or multi-stage joins, use the exposed Workflow under the chosen session setting or explicit user request. Keep branching and intermediate results in the native script (`agent`, `parallel`, `pipeline`, `phase`); set bounded worker turns and return compact artifact references. The documented runtime ceiling is 16 concurrent (less on smaller machines) and 1,000 total; choose much smaller limits when enough. Saved workflows may nest one level. Separate phases that require human confirmation into different runs. Use `/workflows` to inspect or stop (`x`), and resume (`p`) only in the same session; after a restart rebuild pending work from accepted artifacts. If Workflow is disabled, use ordinary Agents or an enabled Team.
- **CodeBuddy CLI experimental Agent Teams / WorkBuddy native Agent Teams.** For persistent peer collaboration use the exposed `TeamCreate`, background `Agent`, shared Tasks and named `SendMessage`. CodeBuddy CLI needs the enabled feature and an interactive or streaming session. Release dependencies through task completion, let idle teammates claim ready work, and route revisions to the same member. The lead owns new splits. Respect role permissions, including when Delegate mode restricts the lead differently from workers. Lead requests shutdown, waits for settlement, then uses task-owned `TeamDelete`. Use `TaskStop` if exposed for an owned ordinary background task.
- **CodeBuddy Code Web UI Agent Home or IDE Team mode.** Reuse the selected channel, lead, task board, and current team permissions. Let the board own claims and release ready scopes; direct changed dependencies to their actual consumer. Preserve artifact references and use native stop/continue controls where offered.
- **WorkBuddy Expert Team.** Give its lead the outcome, approved sources, ownership, and acceptance checks; reuse accepted artifacts and the existing task. Keep only needed capabilities. User-wide idle-capability controls remain user-managed. Do not assume cloud/team-library access from a local task.
- **Ordinary Agent sessions.** Batch independent calls and relay results through the lead. Prefer a read-only role for exploration. Keep the returned Agent ID with the result; when the tool exposes `resume`, reuse that identity for changed scope. In CLI 2.191.0+ use `model: "inherit"` where offered and the worker should match the session model; honor an explicitly chosen worker model instead. Refill background work on actual completion, and avoid waiting behind unrelated slow work.

Keep Workflow and TeamCreate on native discovery unless the selected session needs them. Respect disabled tools, permission denial, and task-owned cleanup.

[CodeBuddy Workflow](https://www.codebuddy.cn/docs/cli/workflows) · [Agent Teams](https://www.codebuddy.cn/docs/cli/agent-teams) · [WorkBuddy Experts](https://www.codebuddy.cn/docs/workbuddy/From-Beginner-to-Expert-Guide/Function-Description/Expert-Center)
