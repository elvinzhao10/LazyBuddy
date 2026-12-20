# LazyBuddy

![LazyBuddy](lazybuddy-banner.jpg)

**A native workspace for AI-assisted project work in CodeBuddy and WorkBuddy.**

LazySeries helps you research, plan, build, review and hand off work with your existing assistant. Ask in natural language. Larger tasks can use native parallel workers, a shared project record and an interactive Canvas. Simple tasks stay direct.

**Current release v2.0.1** brings the six LazySeries integrations to one visual project workspace. The assistant stays in your chosen app, using its native tools and worker capabilities.

[Get started](#get-started) · [Dashboard](#dashboard) · [Workflow examples](docs/reference/workflows-2.0.0.md) · [Host setup](#host-setup) · [Documentation](docs/README.md) · [Release notes](RELEASE_NOTES.md)

## Why 2.0?

The earlier workflow harness focused on coding, durable plans and verification. Version 2.0 expands that foundation into day-to-day project work.

| What you see | What changes in the work |
| --- | --- |
| Focused Canvas with insights, work and context | Browse a complex plan through interactive charts, decisions, workflows and source-backed details. |
| Native visualization tool | Ask for a new widget or update an existing title. The tool discovers accepted revisions and saves through the project command, preserving edit history. |
| Agents view | Follow reported worker activity, outcomes and dependencies, then inspect individual attempts. |
| Adaptive coordination | Use a direct session for a clear task and native parallel workers for independent research or construction. |
| Focused evidence | Verify the actual result and meaningful edge cases. Retain decisions and handovers between sessions. |

The shared project model, Canvas and visualization formats work across the family. Model providers, worker scheduling, peer messages, cancellation, permissions and live tools remain native to each host. Availability is listed in the host guide.

## One workspace, different kinds of work

- **Research and analysis** — delegate independent source questions, compare findings and preserve decisions.
- **Engineering and delivery** — plan dependencies, implement, run focused checks and track blockers.
- **Operations and writing** — reconcile inputs, build schedules or handovers and revise them when facts change.

## Dashboard

![LazySeries Canvas with a generated plan and interactive widgets](docs/images/dashboard-canvas.png)

Canvas combines the plan, metrics, charts, workflows and decisions. Select a chart period to inspect exact values. Agents can generate and update widgets using the native project interface; humans can edit registered source or use the visual editor.

![LazySeries Agents view with progress and worker activity](docs/images/dashboard-agents.png)

Agents shows native worker observations, recorded outcomes and linked run details when the host exposes them. A recorded task outcome and verified completion have separate meanings. Screenshots show example project data.

## Get started

**Requirements:** Node.js **24** (recommended) or **22**, Git, and **Python 3.11+**.

**Install:** use the [v2.0.1 release page](https://github.com/elvinzhao10/LazyBuddy/releases/tag/v2.0.1) when the tag and assets are available. Check `SHA256SUMS` before using the archive. The [installation guide](docs/03-install-and-host-verification.md) covers the native host route, upgrade and recovery.

For guided setup, paste this into your assistant:

```text
Help me set up LazyBuddy for this project:
https://github.com/elvinzhao10/LazyBuddy/tree/v2.0.1
Follow AGENTS.md and the installation guide for my app.
Use the official v2.0.1 tag and the verified release archive.
Explain the setup and confirm the integration in a fresh session.
```

After setup, open a project and try:

```text
Read the project sources. Make a concise plan, produce the requested result,
show important decisions and progress in the dashboard, and verify what matters.
```

Ask the assistant to open the project dashboard. Use the returned local URL in your host's browser and connect using the supplied credential file. See the [2.0 workspace tutorial](docs/reference/workflows-2.0.0.md#canvas-and-agents) for navigation and the [installation guide](docs/03-install-and-host-verification.md) for setup and recovery.

## Use the amount of structure you need

| Task | Try asking |
| --- | --- |
| A clear fix | “Fix this error and verify the change.” |
| A larger feature | “Make a plan before changing files.” |
| A review | “Review this diff and explain the remaining risks.” |
| Ongoing work | “Continue from the last checkpoint.” |

You can also use `/lazy-ulw-plan <goal>` and `/lazy-start-work <plan>` where your app exposes the packaged commands. Plans remain yours to edit, and remembered decisions do not override your current instructions.

[Workflow guide](docs/04-workflow-playbooks.md) · [Verification and completion](docs/05-evidence-and-completion.md)

## Host setup

[Host versions and observed compatibility](docs/reference/host-status-2.0.0.md).

| Client | Integration |
| --- | --- |
| CodeBuddy CN CLI / IDE | Native marketplace integration. |
| WorkBuddy | Full-plugin support depends on the app build; Skills and MCP are available as a recovery route. |

The mainland Chinese CodeBuddy and WorkBuddy releases are the primary acceptance targets. Maintained international builds may share the integration, but are outside the tested 2.0 installation routes. App capabilities vary by version and client. Use the [host guide for 2.0](docs/reference/host-status-2.0.0.md) for compatibility and setup. The local dashboard opens in the supported host browser or a same-machine browser.

## Evaluation

See the [2.0 professional-work evaluation](docs/reference/evaluation-2.0.0.md) for matched hosted results across 25 public GDPval briefs, including iterative audit, correction and an interactive handover. Native workers can improve output quality at additional latency and token cost, depending on the workload. The comparison was run in Kimi Code; host-specific acceptance remains in the host guide.

## Documentation

- [Install and verify your integration](docs/03-install-and-host-verification.md)
- [Everyday workflows](docs/04-workflow-playbooks.md)
- [Dashboard and package capabilities](docs/README.md)
- [Update, recover, or remove an installation](docs/reference/host-routes.md)
- [What changed in 2.0.1](RELEASE_NOTES.md)

## LazySeries family

Choose the integration for your assistant. Each package runs independently.

| Project | Host |
| --- | --- |
| [**LazyBuddy**](https://github.com/elvinzhao10/LazyBuddy) | CodeBuddy · WorkBuddy |
| [LazyTrae](https://github.com/elvinzhao10/LazyTrae) | TRAE |
| [LazyQoder](https://github.com/elvinzhao10/LazyQoder) | Qoder |
| [LazyZCode](https://github.com/elvinzhao10/LazyZCode) | ZCode |
| [LazyKimi](https://github.com/elvinzhao10/LazyKimi) | Kimi Code |
| [LazyDeepSeek](https://github.com/elvinzhao10/LazyDeepSeek) | DeepSeek Harness |

## Contributing

[Contributions](CONTRIBUTING.md) and issues are welcome. Report security concerns through [SECURITY.md](SECURITY.md).

Inspired by [LazyCodex](https://github.com/code-yeongyu/lazycodex). See [NOTICE](NOTICE) for attribution. Licensed under [MIT](LICENSE).
