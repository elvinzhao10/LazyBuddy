# Work naturally with LazyBuddy 2.0

Open a trusted local project in your native host after [installation](../03-install-and-host-verification.md). Ask for the outcome you need. The assistant selects direct work or native parallel workers according to task shape, available tools and scope. The [host compatibility guide](host-status-2.0.0.md) and [native routes](host-routes.md) describe the capabilities of this platform.

## Start with a real task

```text
Compare the three venue offers and the demand forecast in this folder.
Respect the eligibility rules and budget. Research the independent sources,
then build an offline calculator and a short operational handover. Show the
important metrics, tradeoffs and dependencies in my Canvas. Update the
calculator and Canvas when the forecast changes. Test the normal case and a
budget boundary. Keep literal source IDs and ownership in the handover.
```

This pattern also works for a technical design review, procurement analysis, field operations, data reconciliation or a report. For a small question, simply ask it. A large plan or fleet is useful when independent work is ready and its handoff has a clear consumer.

## Canvas and Agents

![Canvas showing the example venue rollout](../images/dashboard-canvas.png)

- **Overview** shows current plans, attention and meaningful project metrics.
- **Plans** opens the focused Canvas. Insights, Work, and Context filters keep large plans navigable. The chart period picker exposes exact numbers, sortable comparisons preserve original data, and the same-title update replaces the registered widget. Use Back to plans for the index.
- **Agents** shows reported workers, outcomes, native task dependencies and attempts. Use the Running and With failures filters, then open a specific attempt. An absent worker ID is never reconstructed as an active agent.

![Agents view showing example activity and dependencies](../images/dashboard-agents.png)

The example captures use benchmark-derived source data and illustrative worker activity. A plan widget describes an authored result. Native run records show execution and verification separately. Use the registered plan editor to preview and save a human change, or ask the agent to update a uniquely titled widget. The native visualization tool obtains the accepted revision and digest, checks the source, and saves through the normal project command. A saved receipt appears in Activity. The [source-edit/visualization guide](../../lazybuddy-plugin/shared/dashboard/VISUALIZATIONS.md) shows the bounded native formats and direct structured widget API.

## Ask for a visualization, then revise it

Try this in a trusted project with a registered plan:

```text
Show the confirmed capacity, planned attendance and remaining places as a
compact metric group titled Delivery summary. Update that same widget when
the source changes. Keep the plan and decision history available in Canvas.
```

The full project connector offers `visualize` for agents. It takes a discovered `project_id`, registered plan `source_id`, explicit `authority` and one structured `widget` object. Use `project` with `action=project.context` to discover the project and registered sources first. The following example is illustrative and uses the actual widget format:

```json
{
  "project_id": "project:example",
  "source_id": "source:delivery-plan",
  "authority": "local:owner",
  "widget": {
    "type": "metrics",
    "title": "Delivery summary",
    "items": [
      {"label": "Capacity", "value": 183, "unit": "seats"},
      {"label": "Attendance", "value": 171, "unit": "seats"},
      {"label": "Remaining places", "value": 12, "unit": "seats"}
    ]
  }
}
```

Replace the illustrative identifiers and authority with the exact values from the trusted workspace. A uniquely titled widget is replaced on a later call. A missing, ambiguous or externally changed registered source requires reconciliation through the normal project route. Dashboard-only connectors expose service lifecycle operations; choose the full project connector to publish widgets through the native tool.

## Professional-work evaluation

The [extended evaluation](evaluation-2.0.0.md) covers 25 public GDPval briefs, matched hosted sessions, independent rubric feedback, and a multi-stage correction and dashboard workflow. It reports quality, wall time, tokens, worker observations, and limitations. Use the smallest useful coordination pattern and add workers only where their independent outcomes justify the overhead.

## Short research-to-build functional benchmark

A native Kimi 2.10.0 session using GPT-5.4 through Magpie researched the same eight-site synthetic inputs as a general session, produced a functioning offline venue calculator, corrected its allocation when the brief changed, saved revisions, and produced a handover. Both arms used the same model, inputs, acceptance oracle and host. The general arm chose direct reads; the guided native arm launched three read-only workers.

| Metric | General session | Guided native workflow |
| --- | ---: | ---: |
| Elapsed time | 84.84 s | 73.10 s |
| Requests | 11 | 13 |
| Total input tokens including cache | 190,217 | 155,876 |
| Uncached input tokens | 24,201 | 39,012 |
| Common acceptance checks | 5/7 | 7/7 |
| Observed simultaneous provider calls | 1 | 3 |

The guided run also passed the native publication check with six accepted widget saves. Both built a working browser artifact, but the general session's low-budget case incorrectly hid cost and budget deficit and its generated widget fences were unusable. Live browser interaction confirmed the guided app retained the correct USD 2695 cost and USD 195 shortfall at a USD 2500 budget. The initial guided attempt with Swarm mode off took 103.10 seconds and passed 6/7 common checks. These are single observed paired runs with different cache exposure and provider variability. They demonstrate outcome quality and scheduling behavior for this workload. They do not establish a universal speed or cost improvement.

A later targeted native Kimi 2.10.1 trial exercised the new dedicated visualization tool. It discovered the exact project and updated an existing metric widget through the registered source in 12.41 seconds with five model requests. The earlier strict low-level edit schema trial took 28.53 seconds and did not save an accepted revision. The paired complex workflow benchmark above used the preceding core and helper, so these targeted measurements document the improved publication path separately.

Use native mode selection and focused acceptance to reproduce the workflow with your own sources. Deliverable verification should test meaningful behavior, including a boundary condition when appropriate. Keep decisions and literal evidence references with the source rather than adding repeated generic reviews.
