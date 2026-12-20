# LazyBuddy 1.4.1 native integration

Release 1.4.1: 2026-11-01. The maintainer authorized final audit and publication; published tags and release assets are the distribution authority.

Tencent's current IDE documentation calls the coding app **WorkBuddy Code IDE**.
The installed CN 5.0.0 bundle is named **CodeBuddy CN.app** and uses the
CodeBuddy marketplace and plugin manifests. Its desktop companion is
**WorkBuddy**, whose full-plugin behavior remains build-specific. That app's
recovery route is Skills plus manually configured MCP.
[WorkBuddy Code IDE overview](https://www.codebuddy.cn/docs/ide/User-guide/Overview)

## Native versus portable behavior

The app owns plugin discovery, native tools, user settings, model/provider selection, permissions and live sessions. This package contributes the appropriate manifests/project assets and bridges. The shared local dashboard, verification and run ledger remain package capabilities; a working browser fallback is not native embedding. Do not start a parallel loop/scheduler or copy host settings into package state. Simple requests stay direct.

## Current host versions

The December 18, 2026 release check found standalone CodeBuddy CLI 2.191.3
and WorkBuddy Code IDE 5.0.0. The Apple Silicon update feed publishes
WorkBuddy CN 5.13.2 (build 46730741). Installed 5.13.1 passed the final
dashboard Browser check. Use the host's Goal lifecycle and per-turn usage
events when the selected build provides them.
[CodeBuddy CLI](https://www.codebuddy.cn/docs/cli/cli-reference) ·
[IDE migration](https://www.codebuddy.cn/docs/ide/Getting-Started/Upgrade-5.0) ·
[WorkBuddy releases](https://www.workbuddy.ai/docs/workbuddy/Changelog)

The 5.13.2 release fixes abnormal context trimming on resumed long
conversations, repeated Expert Team usage accounting, and repeated image
inspection that could stall HTML optimization. Preserve the native
conversation and reuse accepted artifacts on resume, with a focused visual
check when its material changes. Use the 5.13 temporary conversation feature
for a short side question where available; it inherits the main context and
can share files. The native idle-capability reminder in 5.13.1 offers a review
of unused plugins and skills. Keep task capabilities scoped to current needs
and leave user-wide enablement choices to the user.
[WorkBuddy CN changelog](https://www.workbuddy.cn/docs/workbuddy/Changelog)

In CodeBuddy CLI 2.191.3, use the bare discovered role name (for example
`lazybuddy-explorer`) when invoking the native Agent tool. The slash command
namespace is separate. Subagent `skills` entries load at startup, so only
mission-specific packaged guides are listed; an empty list keeps the role
self-contained. Read a specialized guide only when the assigned work needs
it. A native Skill fork is suitable for a bounded isolated outcome when the
host and skill support it; the lead owns the dependency handoff.
[Subagent fields](https://www.codebuddy.cn/docs/cli/sub-agents) ·
[Skill forks](https://www.codebuddy.cn/docs/cli/skills)

When the user selects an IDE Team in CodeBuddy 5.0 or later, use its
native lead and member messages for ownership and handoffs. When the
user selects a WorkBuddy Expert Team, give its lead the deliverables,
approved sources, and acceptance criteria. Reuse the team's relevant
artifacts and keep follow-up work in that task. CLI Agent Teams has
its own Task board and messaging contract. For a follow-up in the same
live team, send the change to the member who already holds that context.
CodeBuddy can bring a completed member back when it receives a message.
In 2.191.0, streaming input supported native teammates. The isolated
fixture saw a named member's message reach a second member's model
context, followed by a narrow update to an existing member. Single-shot
print ran those Agent calls as ordinary subagents. For native Teams,
use an interactive session or `--input-format stream-json`.
Signed-in IDE Team and WorkBuddy Expert Team acceptance remain open.
[IDE Team mode](https://www.codebuddy.cn/docs/ide/Features/Team) ·
[WorkBuddy Expert Teams](https://www.codebuddy.cn/docs/workbuddy/From-Beginner-to-Expert-Guide/Function-Description/Expert-Center) ·
[CLI Agent Teams](https://www.codebuddy.cn/docs/cli/agent-teams)

For a wider CodeBuddy Code run, Dynamic Workflows can schedule batches
and dependent phases through the native workflow. The Workflow
`parallel()` helper has a documented 16-call cap and workers also share
the native root-session capacity. Only a parent workflow can invoke a
saved child workflow. Resume is scoped to the same CodeBuddy session.
Observe the native `task_notification` terminal event in stream JSON.
In the isolated 2.191.0 headless test, `NoDefer(Workflow)` exposed the
tool schema to a loopback model. The default native permission mode
denied the resulting Workflow invocation. A successful parent result
can therefore leave the Workflow unstarted.

Keep native tool discovery for ordinary work. In one 2.191.0 loopback
fixture with the same selected tool set, the product's default loading
sent 25,517 initial tool-declaration bytes. Eager exposure added
TeamCreate and Workflow and sent 52,954 bytes. If the session explicitly
needs immediate access, apply `NoDefer` to the required tool in its tool
list. Permission rules remain separate.
[Deferred tool controls](https://www.codebuddy.cn/docs/cli/tool-defer-overlay)

Keep explicit immediate loading on the project-bound dashboard-only export.
CodeBuddy CLI 2.191.3 exposed its single 443-byte declaration in the first
model request during the isolated normal-start check. With a two-second
connector startup delay, the same session recovered the declaration and
opened the correct project after a ToolSearch call. Removing the explicit
loading flag left the dashboard undiscoverable in the tested delayed
first-turn routes. The full tool set can still use CodeBuddy's defaults.
[Slow MCP discovery release note](https://www.codebuddy.cn/docs/cli/release-notes/v2.191.2) ·
[First-prompt MCP loading](https://www.codebuddy.cn/docs/cli/mcp-first-run-status)

[Dynamic Workflows](https://www.codebuddy.cn/docs/cli/workflows) ·
[Shared worker limits](https://www.codebuddy.cn/docs/cli/env-vars) ·
[Workflow lifecycle events](https://www.codebuddy.cn/docs/cli/workflow-stdio-protocol)

When Agent Home orchestration is enabled in CodeBuddy Code Web UI,
use its existing lead, channel, and board for persistent peer work.
Send a dependency change to the task's actual executor and keep the
artifact link on the board. Agent Home's autonomy settings apply to
eligible Web UI sessions and colleague jobs.
[Agent Home settings](https://www.codebuddy.cn/docs/cli/settings) ·
[Actual executor tracking](https://www.codebuddy.cn/docs/cli/release-notes/v2.178.0)

CodeBuddy CLI 2.191.1 accepted LazyBuddy's CodeBuddy plugin and marketplace
manifests through its native `plugin validate` command. The structured runner accepts an optional
`--context-window 128k` (or another host-supported budget) for one process
without editing user settings. With `stream-json`, the runner preserves
the native terminal result, including `response._meta["codebuddy.ai/sessionCost"]`
when the selected host emits that report. Use a real session to measure
native cost; the manifest check does not activate the plugin.

Use standalone `codebuddy` for the structured CLI runner. The IDE's
`buddycn --cli` entry on CN and `buddy --cli` on international builds use
the IDE's shared service. The installed IDE wrapper rejects
`--strict-mcp-config`, which the packaged runner requires. The runner
reports `standalone_codebuddy_cli_required` for a resolved IDE launcher.
Use the vendor's **Switch to CLI** action or IDE ACP route to work in an
existing IDE conversation.
[IDE CLI and ACP](https://www.codebuddy.cn/docs/ide/release-notes/release-notes)
[Native CLI flags](https://www.codebuddy.cn/docs/cli/cli-reference) ·
[Session cost report](https://www.codebuddy.cn/docs/cli/release-notes/v2.189.0)

CodeBuddy CLI 2.191.0 adds an explicit `model: "inherit"` option for
ordinary Agent dispatch. Use it to match workers to the lead's current
model when requested, including after a model switch. An isolated
2.191.1 CLI run executed eight independent calls with the same loopback
model. After reopening the parent session, `Agent.resume` restored one
worker's earlier result and accepted a revised prompt. Keep each Agent ID
with its artifact, and resume only the owners whose inputs changed.
Keep session-only plugin overrides and ACP submission keys in the host.
[CodeBuddy CLI 2.191.0 release](https://www.codebuddy.cn/docs/cli/release-notes/v2.191.0) ·
[Resumable Agents](https://www.codebuddy.cn/docs/cli/sub-agents)

CodeBuddy 2.191.1 can pause a turn at a spending threshold when the host
advertises support. Leave the continuation decision with the host. A
paused turn remains in progress and can be handled in its original session.
[CodeBuddy CLI 2.191.1 release](https://www.codebuddy.cn/docs/cli/release-notes/v2.191.1)

For native stream-JSON benchmarks, identify a turn by session and request
ID and a stage by its stage ID. The terminal usage snapshot and the
matching result metadata represent the same turn. Keep session cumulative
usage separate when accounting for work and include every observed agent
turn before claiming a total for the team.
[CodeBuddy per-turn usage](https://www.codebuddy.cn/docs/cli/stream-json-turn-usage)

## Open the dashboard in the browser

Call the status-dashboard MCP tool `dashboard_service` with `action: open`
and the project ID. For an initialized project with no run, omit `run_id`.
Supply an existing `run_id` to include run-specific views. The reply includes
manual browser routes for CodeBuddy IDE, WorkBuddy and CLI.

In CodeBuddy IDE 5.0, open **Browser → New Browser Tab** with the toolbar
button or **Option+Command+/** on macOS and enter the returned URL. The IDE's
`/preview` Skill can also select a running service in an executable mode.
CodeBuddy CN IDE 5.0.0 loaded and restored the authenticated project on an
earlier dashboard build through that toolbar route. In WorkBuddy CN 5.13.1,
use the right-sidebar Browser's address field. Open a new browser tab from
that panel if needed. Native Refresh restored the authenticated plan, its
decision comparison, and its HTML widget. If clipboard input does
not reach the embedded form, type the key directly, then choose **Connect**.
Session restoration uses the current tab's session storage. The dashboard
asks for the key again when the session expires or storage is unavailable.
CodeBuddy CLI can start the dashboard and hand the URL to a desktop browser.
[CodeBuddy Browser](https://www.codebuddy.cn/docs/ide/User-guide/preview) ·
[WorkBuddy right sidebar](https://www.workbuddy.ai/docs/workbuddy/From-Beginner-to-Expert-Guide/Function-Description/Right-Sidebar)

The public Apple Silicon update feed offers WorkBuddy CN 5.13.2; the native browser observations above cover installed 5.13.1.
The 5.13 series also documents custom menus for opening embedded pages
or handing URLs to the system browser. Use the verified sidebar route for
the loopback dashboard.
[CN release notes](https://www.codebuddy.cn/docs/workbuddy/Changelog) ·
[CN Apple Silicon update feed](https://www.workbuddy.cn/v2/update?platform=workbuddy-darwin-arm64)

Use the complete loopback URL returned by the service. Read the protected
access key locally and paste it into the dashboard's Connect form. Keep the
key out of URL parameters, conversation transcripts, and screenshots. If the
host browser cannot reach that loopback address, use the system browser on
the machine running the service.

## Open from an MCP Apps launcher

For dashboard-only access in an initialized local project, generate a
stdio declaration with Python 3.10 or newer and Node on your shell's PATH:

```sh
python3 lazybuddy-plugin/scripts/lazybuddy-mcp-profile.py \
  --dashboard-only --project-dir "/absolute/path/to/project"
```

Where WorkBuddy offers its custom MCP JSON editor, merge the
`lazybuddy-dashboard` entry into `mcpServers`. Use this entry for a
dashboard-only workspace. The package binds the server to the selected
project and exposes `dashboard_service` plus the launcher on clients
that negotiate it. The export captures absolute runtime paths so desktop
launch works with a different PATH. Generate it again after moving the
package, the project or either runtime.
[WorkBuddy custom MCP release notes](https://www.codebuddy.cn/docs/workbuddy/Changelog)

CodeBuddy CLI can load the same export for one session with
`--mcp-config <file> --strict-mcp-config`. The dashboard-only profile marks
its connector for immediate tool loading. It exposes the dashboard as
`mcp__lazybuddy_dashboard__dashboard_service` in a text-only CLI session.
Use the normal permission flow when invoking it.
[CodeBuddy MCP configuration](https://www.codebuddy.cn/docs/cli/mcp)

WorkBuddy Code Web UI and supported embedded IDE clients document MCP Apps
support. When the MCP client advertises the HTML App capability, LazyBuddy
also offers `open_dashboard` with the same project ID and optional run ID.
The launcher displays the local address and asks the host to open it when
you click **Open dashboard**. If the host cannot open the link, paste the
address into the WorkBuddy right-sidebar browser, CodeBuddy IDE Browser,
or a browser on the machine running the dashboard. The launcher shows the
protected file's relative location in the workspace. Read the key locally
and enter it in the dashboard's Connect form. For an older launcher result
without a file location, use `dashboard_service` with `action: status` and
the same binding.

In a terminal or any other text-only client, use `dashboard_service`
directly. WorkBuddy Desktop also documents interactive MCP apps in task
conversations or the right-side artifact panel. LazyBuddy's launcher
negotiation, rendering, and link action in that desktop host still need a
live-session check.

In the installed WorkBuddy CN 5.12.3 and staged 5.13.1, **Experts · Skills ·
Connectors → Connectors → Custom connectors** was visible. Clicking it in the
signed-in session did not open a setup dialog. If the same happens, check the session's
custom MCP availability in WorkBuddy's Security Center. For immediate
dashboard access, use the verified right-sidebar Browser with the loopback
URL. Keep the IDE and CLI connector configuration scoped to their own hosts.
[WorkBuddy connector setup](https://www.codebuddy.cn/docs/workbuddy/From-Beginner-to-Expert-Guide/Function-Description/Connector) ·
[WorkBuddy custom MCP controls](https://www.codebuddy.cn/docs/workbuddy/From-Beginner-to-Expert-Guide/Function-Description/Permission-Modes) ·
[MCP Apps host support and link action](https://www.codebuddy.cn/docs/cli/mcp-apps) ·
[WorkBuddy Desktop MCP app interface](https://www.workbuddy.cn/docs/workbuddy/Conversation#使用-mcp-应用界面)

## Acceptance and release gates

- Package: version classification, load/contract checks, relevant adapter regressions and extracted-archive validation.
- Host: record exact client/build/route, verify one command/Skill, roles/hooks as applicable and six project-bound MCP connections. These model-driven tests remain deferred; absent evidence stays pending.
- Release: green CI at the exact PR head, matching 1.4.1 runtime/manifests, self-contained archives and recorded digests. After maintainer authorization, merge the verified head, tag the merged revision, run the gated release workflow and verify the published asset. Keep auto-merge disabled and do not bypass failed gates.

See [platform audit](platform-status-2026-10-30.md) for first-party documentation, build distinctions and known limits; [host capability matrix](../10-host-capability-matrix.md) for route-specific contracts; and [release notes](../../RELEASE_NOTES.md) for the complete combined scope. Historical dated records retain their original version and observations.
