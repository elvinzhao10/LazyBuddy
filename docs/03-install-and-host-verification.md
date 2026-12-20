# Package delivery

## 2.0.0 installation and upgrade checklist

[Host versions and observed compatibility](reference/host-status-2.0.0.md).

1. Select the supported route for your installed CodeBuddy and WorkBuddy client. Use official host documentation for account configuration.
2. Select the checksummed versioned archive or immutable published source revision. Keep the previous package and its receipt for recovery.
3. Follow the durable lifecycle and native plugin or connector instructions below for the selected host. Keep existing user configuration and project records.
4. Start a fresh native session. Confirm the expected plugin or MCP connector is available. Open a disposable plan in the host browser using the returned local dashboard URL and access key.
5. Confirm project identity and one real workflow. Package readiness, live connector discovery, hosted execution and native browser rendering are separate observations.

### Install the versioned archive

The [v2.0.0 release page](https://github.com/elvinzhao10/LazyBuddy/releases/tag/v2.0.0) provides immutable assets once published. Download `lazybuddy-v2.0.0.tar.gz` and `SHA256SUMS` from that release. Verify the archive entry in `SHA256SUMS` before extracting or installing. The commands below use the local host installation path; keep the extracted directory or package prefix while referenced. Use a disposable workspace/profile for initial acceptance. The durable GitHub-pinned lifecycle is described separately below.

Extract the verified marketplace archive into a retained directory. In a new, disposable CodeBuddy CLI profile, add the extracted release root and install the plugin:

```sh
codebuddy plugin marketplace add "/absolute/path/to/extracted-release"
codebuddy plugin install lazybuddy@lazybuddy
codebuddy plugin list
```

The 2.191.3 CLI accepted and listed the local 2.0.0 candidate as enabled in an isolated profile. WorkBuddy uses its native full-plugin route described below. A CLI installation does not establish WorkBuddy activation.

After installation, inspect the exact plugin or connector in the selected host, open a local dashboard on a sample workspace, and reload it. Use the corresponding host uninstall/remove operation to leave the disposable profile clean, and retain the previous archive for rollback.




This page explains the deployment boundary in code terms. A plugin package contains files a host may load; it does not contain the host's marketplace database, session state, or connector process table.

## Native route and host status

This documentation boundary covers `codebuddy-cli`, `codebuddy-ide`, and
`workbuddy`; the current package version is v2.0.0. Marketplace is the default
full-plugin route for CodeBuddy IDE and WorkBuddy. The Skills/manual-MCP route
is recovery-only and mutually exclusive with a full-plugin route. v2 records
native mode as `invoke-documented`, `observe-only`, `descriptor-only`, or
`unavailable`; public label as `documented-tested`, `documented-untested`,
`observed-build-specific`, or `unavailable`; and evidence scope as `package`,
`probe`, or `current-session`. Package readiness does not prove a live host.

Automatic workflow selection uses task risk and complexity to select the
smallest sufficient existing workflow. Before a fresh host observation, this is
only a selection record; it does not prove a workflow loaded or dispatched.

## Durable lifecycle

After the official tag is published, select `https://github.com/elvinzhao10/LazyBuddy/tree/v2.0.0` as the verified source revision for onboarding or update. Preserve the previous version and its receipts. Use the matching native host route. The local archive procedure above does not create a durable source lifecycle receipt.

Prerequisites are **Node.js LTS 24 (recommended) or 22 (supported alternative)** and **Git**. The lifecycle also accepts Node.js LTS 20 for compatibility. Bootstrap `onboard`
only from `https://github.com/elvinzhao10/LazyBuddy.git`. After promotion use
`node "<install-root>/LazyBuddy/launcher.js"` for `update`, `status`, and
plan-first `offboard`. The exact tree is
`LazyBuddy/{active.json,launcher.js,releases/,receipts/,rollback/,staging/,locks/}`;
the bootstrap checkout may be deleted.

Default install roots are `~/Library/Application Support/LazySeries` on macOS,
`${XDG_DATA_HOME:-~/.local/share}/lazyseries` on Linux, and
`%LOCALAPPDATA%\LazySeries` on Windows. A moved same-version ref requires
`--confirm-revision <full-sha>`. A stale Node runtime requires scoped
offboard/re-onboard, not receipt edits. Platform paths are package behavior,
not host proof: **HOST READINESS: PENDING** until current observation.

## Host onboarding

Open or link the durable release selected by `status` in the selected host, give the agent
`https://github.com/elvinzhao10/LazyBuddy`, and type `onboard`. The agent asks
which host is in use, runs safe package checks, and reports package readiness
separately from host readiness. Before a host-managed marketplace, plugin,
Skills, or connector change it asks for approval, then gives one exact action
and waits. After the response it inspects the host with Computer Use; any
reload/new-session step is separate. WorkBuddy's supported fallback is Skills
import plus six individual manual local MCP connectors. Files or load-check
output never imply WorkBuddy commands, agents, hooks, or MCP loaded without a
real full-plugin session. Host proof must show one real Skill/command and every
expected MCP connection. If Computer Use is unavailable, a user-pasted verbatim
status or screenshot is observed evidence; otherwise **HOST READINESS:
PENDING**.

Route status is explicit: the local marketplace is the **documented CodeBuddy
CLI route and the preferred CodeBuddy IDE route whenever the CodeBuddy CLI is
available**. WorkBuddy uses `.workbuddy-plugin/plugin.json` as its default
marketplace full-plugin route. The `manual-skills-mcp-fallback` is recovery
only. Package checks never upgrade any route to host proof.

## Copyable versus observed state

`lazybuddy-plugin/` can be copied and checked in isolation. `scripts/lazybuddy-load-check.sh` inspects the selected package root, manifests, inventories, declarations, executable scripts, and tooling contract. `lazybuddy-plugin-doctor.sh` adds health diagnostics. Neither script asks a host to install a plugin or open an MCP connection.

The host is a second runtime. CodeBuddy and WorkBuddy choose how plugins are discovered, when hooks receive events, and when MCP launchers are spawned. The package models that with declarations and tests; it deliberately does not scan or mutate host-owned paths to infer success.

## Two evidence channels

```mermaid
flowchart LR
    Copy["copied package"] --> Check["load-check / doctor"] --> Ready["package readiness"]
    Host["selected host"] --> Session["new/reloaded session"] --> Live["observed integration"]
    Ready -. does not imply .-> Live
```

The first channel supports claims about package contents. The second supports claims about host loading. Keeping the channels separate is what lets uninstall be safe: package removal cannot guess where a host stored marketplace or connector data.

## Delivery surfaces

CodeBuddy CLI uses these documented terminal commands against the absolute
active durable release root printed by `status --route
codebuddy-marketplace` (not a source checkout or nested `lazybuddy-plugin/`):

```text
codebuddy plugin marketplace add "<active-durable-release-root>"
codebuddy plugin install lazybuddy@lazybuddy
```

Inside a CodeBuddy session, the interactive `/plugin` menu is equivalent; do
not use the slash forms as terminal commands. CodeBuddy IDE uses that same
user-scope CLI marketplace route whenever the CLI is available; its supplied
GUI Add local directory flow failed. If the CLI is unavailable, use the public
Skills import plus manual MCP JSON fallback. WorkBuddy uses the active
release's `.workbuddy-plugin/plugin.json` marketplace source. The recovery-only
fallback remains Skills-only import plus six manual connectors and excludes commands, agents, and
hooks. Full plugin/manual coexistence is unsupported: stop the session, remove
only old LazyBuddy entries through the host UI, choose one route, start a new
session, and verify it.

For CodeBuddy IDE, the GUI full-plugin sequence is an observed-build
alternative only: add the release root as a local directory marketplace, wait
for discovery, install as a separate action, fully restart, then verify a fresh
session. The supplied GUI flow failed, so prefer the CLI route and retain
**HOST READINESS: PENDING** until observed.

### WorkBuddy marketplace full-plugin boundary

The nested `.workbuddy-plugin/plugin.json` remains the default marketplace
source even without a public manifest schema. Never inspect or mutate private
WorkBuddy registries. This package preflight remains read-only:

```bash
bash lazybuddy-plugin/scripts/lazybuddy-workbuddy-preparation-check.sh \
  --project-dir "<absolute-project-root>"
```

It prints `HOST_PREPARATION=not-applied`, `HOST_MUTATION=none`, and
`HOST_READINESS=pending`; `--apply` refuses. Treat supplied QA as historical
observed behavior, never as permission to reproduce undocumented host state.

The supplied 2026-07-18 macOS reports inspected WorkBuddy v5.2.6 on macOS; the
CodeBuddy exact host version/build was not recorded, and an unsupported build
remains **HOST READINESS: PENDING**. The fallback's exact
non-mutating six-entry JSON—with absolute release-local `server.sh` arguments,
`cwd`, `CWD`, and `CODEBUDDY_PROJECT_DIR` set to the consumer project—is in
[Host routes](reference/host-routes.md#manual-connector-specification).

`.codebuddy/settings.json` is shareable non-secret project scope; ignored
`.codebuddy/settings.local.json` is local/machine scope, and secrets must never
be committed. `--plugin-dir` is development/testing only, never persistent.
The detailed host adapters are in [Host capability matrix](10-host-capability-matrix.md)
and [Host routes](reference/host-routes.md).
