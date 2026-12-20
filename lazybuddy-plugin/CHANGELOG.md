# LazyBuddy Plugin Changelog

## [2.0.1]

- Make portable asset inventory ordering deterministic across platforms.
- Align the current package and runtime versions.

## [2.0.0] — Release candidate

- Visual project workspace for engineering, research and operations.
- Adaptive native collaboration with structured, editable visualizations.
- Updated setup, onboarding and release documentation.

## [1.4.2] — Release candidate

- Refined visual Canvas with editable metrics and multi-series trends.
- Adaptive native collaboration and scoped verification; bounded worker observations.
- Local release candidates pending publication.

## [1.4.1] — 2026-11-01

Prepare the combined verification/history/scale release, native adapter guidance and consistent runtime/MCP identities. See the root release notes and 1.4.1 integration guide. Model-driven host acceptance remains deferred.

### Verification, history and scale

Release **1.4.1** combines the former 1.4.1 and 1.4.2 verification, history and scale scope. Live-host acceptance is **deferred by the maintainer as of 2026-10-30**, and remains pending.

- Retain versioned verification scenarios, compare attempts by their source/criterion/plan subject, and promote an observed failure into an unverified regression scenario.
- Bind rerun review to the exact plan, criterion and captured source. Pending, rejected, stale and used approvals cannot authorize another native attempt; independent verification remains required.
- Inspect checkpoint/decision history through authenticated, paginated reads. Deduplicate identical runtime events with transactional recovery while retaining the original ledger and failed attempts.
- Preserve first-review plan bytes, correct legacy review-state updates, and harden owned-process cleanup against PID reuse and exit races.
- Reduce repeated replay and unnecessary review-source capture in measured local cases. These measurements do not establish whole-task latency, token or cost savings.

CodeBuddy and WorkBuddy remain separate acceptance surfaces. The current official platform audit records regional/version differences; temporary development loading does not establish persistent installation.

See the [1.4.1 completion record](docs/verification/1.4.1-completion.md).

## [1.4.0] - 2026-10-27 — official platform audit

Compare current official release indexes and feature contracts; document host-version observations and the IDE change-list limitation. Package checks do not establish host activation. See the platform audit in the release root.

## [1.4.0] - Vendored dashboard core and authenticated browser service

- Vendor the family's portable dashboard core (`shared/dashboard/`) with a hash-pinned `shared/dashboard.vendor.json`; distribute it with `scripts/vendor-dashboard.mjs` and guard family drift in CI.
- Add the authenticated loopback browser dashboard (Work, Verification, and Plan-edit views, task inspector, evidence preview, queue planning; queue edits never start work) and two new `status-dashboard` tools: `dashboard_service` and `copy_task_context`.
- Regenerate the marketplace route contract after the accepted payload changes; keep no-drift plan sync from rewriting state and events on cosmetic or fenced-example edits.
- State honest capability labels: browser, transactional edits, project queue, context copy, and observations are available; host embedding, chat handoff, and wake are unobserved. See the root release notes.

## [1.3.5] - Runtime verification and platform clarity

- Execute real runtime-floor exercises and check optional LSP requirements separately.
- Bound hook input and avoid payload-sized process arguments while preserving host contracts.
- Refresh platform identities and native feature guidance; begin shared verification code.
- Carry reviewed dependency patches in a new versioned release.

## [1.3.4] — 2026-09-30

- Serialize task claims and iteration limits; preserve blocked and exhausted outcomes without completion authority.
- Preserve run history, reject stale snapshot commits, and require every intended task done before finalization.
- Isolate malformed verification requests and return MCP content blocks; record advisory hooks through the transaction authority.
- Repair native adapter and package lifecycle boundaries; retain explicit pending host acceptance. See the root release notes.

## [1.3.3] - 2026-09-28

Local candidate: restricted-role hook hardening, deferred MCP protocol endpoint, and Python cache inventory exclusion. See RELEASE_NOTES.md for verification limits.

## [1.3.2] - 2026-09-25 (release candidate)

- Verifier reports are written incrementally to run-scoped evidence and tied to current task identity before completion.
- Stage checks use focused scopes and a compact digest; completion events replace active polling and guessed worker death.
- Role-aware hooks deny orchestrator product writes and verifier writes outside the report path when agent identity is present.
- Package version, runtime identity, and marketplace inventories are aligned; live host readiness remains pending.

> **Historical/non-operational record.** This dated change history is retained for context only. In a repository checkout, current guidance is in `README.md`, `AGENTS.md`, and `lazybuddy-plugin/README.md`; a copied package should use its local `README.md`.

## [1.3.1] - 2026-09-23

- Follow-up fixes bind evaluation snapshots to bytes, report honest integrity and measurement scope, and close confirmed routing/isolation/context-tool gaps; see RELEASE_NOTES.md for product-specific scope.

- Removed obsolete agent-session attribution and port setup notes; NOTICE and LICENSE retain project credits.
- Updated release metadata, execution isolation, and outcome evaluation. See root RELEASE_NOTES.md for the published release scope and host-readiness limits.

## v1.2.3 — Platform compatibility patch (2026-09-14)

- Host MCP declarations are validated before use: stdio servers require
  a non-empty executable name or path (spaces are supported), string arguments,
  and resolvable bundled launcher paths. HTTP transports require a URL.
  Violations report a typed error naming the server and the remediation, and
  stock declarations continue to pass.
- Setup and status output is actionable. The load check prints the remaining
  step per host and states that enabling a project-scoped MCP surface is a host
  setting rather than an observed connection. Package readiness and host
  readiness remain separate authorities.
- Plan parsing accepts both `## TODOs` and the legacy `## Todos` heading. A
  non-empty plan that parses zero tasks now fails with an actionable error, and
  missing or duplicate task identifiers are reported instead of guessed.
- Workflow and decision-memory features are deferred to v1.3.0 and are not part
  of this patch.

## v1.2.2 — Streamlined adaptive context (2026-09-05)

- Automatic workflow selection now chooses the smallest sufficient existing
  workflow from task risk and complexity without requiring a special command.
  Selection remains selection-only until current host readiness is observed;
  it does not claim host workflow loading or dispatch.
- Current compact task packets are 1,637 bytes rather than 2,285 bytes, a
  648-byte / 28.36% reduction. Required safety, approval, evidence, review,
  and completion gates, plus quality assertions, are unchanged.
- Package versions, generated metadata, current documentation, and release
  guidance now identify v1.2.2. Versioned root release-note files are retired;
  their history remains in Git and this changelog.
- Added compact `TASK/DELTA/REFS/VERIFY` execution dispatch with read-only
  pre-task provenance, stored-plan command binding, safe argv validation,
  runtime/stateful evidence requirements, and identity-bound terminal-result
  recovery. Review reruns retain unaffected current lanes.
- Hardened interrupted pre-state `create-run` recovery: transaction residue is
  rolled back without touching caller files, and the run can be retried.

## v1.2.1 — Compatibility and release verification (2026-08-30)

- Added a blocking cross-platform PR safety net and weekly Node compatibility
  coverage, including stabilized macOS Node 26 module behavior.
- Made efficiency evaluations standalone and corrected diagnostic and security
  fixtures while preserving their evidence and product-boundary checks.
- Advanced current package, runtime, release, and documentation authorities to
  v1.2.1 while retaining v1.2.0 history and migration semantics.

## v1.2.0 — Evidence-bound execution and release integrity (2026-08-28)

- Required fresh revision-bound completion evidence, atomic recoverable run
  state, task-owned leases, bounded cost telemetry, and deterministic
  risk-scaled verification.
- Bound CodeBuddy and WorkBuddy adapters/status to current executable,
  capability, build, and session fingerprints.
- Hardened Python preflight, network, MCP, filesystem, dirty-tree, and
  lifecycle ownership boundaries while preserving user-modified state.
- Updated current plugin, marketplace, tooling, MCP, lifecycle, candidate, and
  documentation authorities to v1.2.0; historical artifacts and independent
  contract versions remain unchanged.
- Added release-version classification, immutable-history checks, offline
  package installation, and synchronized paired-product parity gates.

## v1.1.0 — Native host readiness boundaries (2026-08-19)

This documentation-only release is the current human-facing status guide. It
does not change package manifests, publish a marketplace artifact, or claim a
live host loaded LazyBuddy. It names `codebuddy-cli`, `codebuddy-ide`, and
`workbuddy`; keeps marketplace as the default full-plugin route for CodeBuddy
IDE and WorkBuddy; and keeps Skills/manual MCP recovery-only and mutually
exclusive with the full-plugin route.

v2 status language distinguishes native modes `invoke-documented`,
`observe-only`, `descriptor-only`, and `unavailable`; public labels
`documented-tested`, `documented-untested`, `observed-build-specific`, and
`unavailable`; and `package`, `probe`, and `current-session` evidence scopes.
Package readiness does not prove a live host. Removal preserves credentials and
all non-LazyBuddy or host-managed entries.

W4.5 and W4.6 are historical v1.0.3 test labels, not current v1.1.0
host-readiness or publication evidence.

## v1.0.3 — Adaptive harness (2026-07-20)

The durable route requires **Node.js LTS 20 or newer** and **Git**, accepts only
`https://github.com/elvinzhao10/LazyBuddy.git`, and provides `onboard`,
`update`, `status`, and plan-first `offboard`. It owns only
`LazyBuddy/{active.json,launcher.js,releases/,receipts/,rollback/,staging/,locks/}`.
`node "<install-root>/LazyBuddy/launcher.js"` works after source deletion.
Same-version ref movement requires `--confirm-revision <full-sha>`; runtime
replacement uses scoped offboard/re-onboard. Package success leaves **HOST
READINESS: PENDING**. Historical WorkBuddy feedback is observed behavior, not
an endorsement of installation through private host state.

### Added

- Local-first onboarding guidance keeps package readiness separate from host
  readiness; host readiness remains **PENDING** until a fresh host session is
  observed.
- Adaptive harness contract (`adaptive-harness-contract.v1.json`) shared
  byte-identical across LazyTrae and LazyBuddy, with paired sha256 digest
  parity and no runtime coupling between repositories.
- Ten behavioral fixtures under `contracts/fixtures/v103/` covering direct,
  assisted, planned, orchestrated, long-horizon, provider-fallback,
  explicit-override, escalation-bound, and responsibility-ownership
  scenarios.
- Thin adaptive adapter for LazyBuddy (`lazybuddy_adaptive_detector.py`,
  `lazybuddy_adaptive_mapping.py`, `lazybuddy_adaptive_snapshot.py`,
  `lazybuddy_adaptive_explanation.py`, `lazybuddy_adaptive_hosts.py`) that
  extends the existing detector, policy, capability, and state seams without
  duplicating execution logic.
- Optional additive `adaptive` snapshot block in run/loop state
  (single-writer, backward-compatible); existing v1.0.2 state without the
  block continues to load.
- Deterministic seven-step decision policy: explicit override then compatible
  continuation then long-horizon then orchestrated then planned then
  assisted then direct, selecting the lowest sufficient mode.
- Bounded escalation: at most two automatic depth escalations per decision,
  after which a blocked-state record is produced.
- Authority-safe capability fallback with substitution reporting through
  existing status surfaces.
- Full-plugin CodeBuddy and WorkBuddy adaptive mappings; the Skills/MCP-only
  route remains an explicitly degraded fallback, not the product target.
- Adaptive explanation through existing status/capability surfaces (mode,
  selected stages, responsibilities, capabilities, not-selected, approval
  required).

### Changed

- Plugin manifests, marketplace metadata, tooling packages, hook/verifier
  banners, documentation clients, and public install guidance updated to
  v1.0.3.
- Existing status/capability surface extended with adaptive explanation when
  an `adaptive` block is present in state.

### Verified behavior

- Continuation resume: compatible snapshots resume the saved stage, mode, and
  escalation state. Incompatible request or revision snapshots reclassify from
  `understand` without mutating prior state. The W4.5 continuation suite passes.
- Evidence freshness: revision fingerprints are carried in adaptive snapshots;
  a changed fingerprint triggers stale reclassification and re-verification
  signalling. The existing `lazy-verifier` surface is reused without a
  parallel lineage store. The W4.6 evidence-freshness suite passes.
- Shared fixture parity: the LazyBuddy runtime matches all ten complete v1.0.3
  snapshots when fixture identity inputs (`decisionId`, `hostFingerprint`,
  `revisionFingerprint`, and `scopeFingerprint`) are supplied separately. The
  all-ten detector regression validates each full decision and snapshot.
- Combined W4.5/W4.6 verification passes 12/12 tests.

### Known Gap (host-only)

- Live-host QA: WorkBuddy and CodeBuddy live-host verification PENDING (no
  live host available in the release session). Package evidence and full
  fixture parity do not substitute for live-host evidence.

### Unchanged

- Authority boundaries: read-only and package-owned capabilities activate
  automatically; installations, persistence, host settings, credentials, and
  remote access require approval.
- Host-readiness boundaries: package evidence is not live-host evidence.
- No new MCP servers, remote providers, host settings, or production
  dependencies. The six existing MCP servers (run-ledger, verification,
  status-dashboard, context-graph, code-intel, docs) plus the lsp server keep
  their identities.
- No cross-repository runtime dependencies.
- No state-store replacement or memory migration.
- No dynamic command or hook registration.
- Explicit named workflows (`lazy-init-deep`, `lazy-ulw-plan`,
  `lazy-start-work`, `lazy-ulw-loop`, `lazy-review-work`) remain
  authoritative.


## v1.0.2 — Current-message onboarding intent (2026-07-18)

- Added the local-first onboarding hotfix: the copied package and local
  CodeBuddy marketplace metadata can be checked from a permanent folder
  without implying a live host installation.
- Made onboarding scan the complete current message and honor the rightmost
  conflicting explicit route while preserving compatible details.
- Routed the exact mixed InitDeep/WorkBuddy UI request to the later WorkBuddy
  UI intent without expanding host-setting or installation authority.
- Aligned active manifests, tooling packages, MCP identities, hook/verifier
  banners, documentation clients, and public install guidance with v1.0.2.
- Made the release-root local marketplace the documented CodeBuddy CLI route:
  add the absolute local root, install `lazybuddy@lazybuddy`, then start a fresh
  session as three separate actions. `--plugin-dir` remains development-only.
- Qualified CodeBuddy IDE and WorkBuddy plugin behavior as observed-build
  routes, retained Skills plus six manual MCP connectors as the supported
  fallback, and documented collision-free migration between the two.
- Clarified `.codebuddy/settings.json` versus ignored
  `.codebuddy/settings.local.json` scope and kept secrets out of committed
  configuration.

### Post-prerelease host-route correction (2026-07-19)

- Made the release-root CodeBuddy marketplace commands the preferred full-plugin
  route for CodeBuddy IDE whenever its CLI is available; the supplied IDE GUI
  Add local directory flow failed, so the UI path is now explicitly
  observed-build-only.
- Recorded the supplied WorkBuddy v5.2.6 macOS build's durable route: after
  explicit user approval, current host-schema inspection, and a validated
  additive merge plan preserving existing registry entries, prepare the cache
  with absolute MCP launchers and explicit project context, then perform one
  GUI **Skills → Plugins → lazybuddy → +** binding. If that schema/merge plan
  cannot be established, use the Skills plus six-MCP fallback. The GUI Install
  action hangs in an orphaned `plugin validate` and is no longer presented as
  an install step; hand-edited `known_marketplaces.json` is documented as
  non-durable.
- Kept Skills plus six manual MCP connectors as the fallback, with commands,
  agents, and hooks excluded unless a fresh host session proves them.

### Verification boundary

- Package checks establish local package readiness only; host readiness still
  requires a fresh CodeBuddy or WorkBuddy session, one real Skill/command, and
  observed state for all six MCP connections. Otherwise host readiness remains
  pending.

## v1.0.1 — Stable CI isolation (2026-07-17)

- Split deterministic package and publication validation from timing-sensitive
  subprocess and CodeGraph lifecycle regressions.
- Kept the deterministic `validate` job suitable for required branch
  protection while exposing lifecycle regressions as a separate advisory job.
- Pinned both CI jobs to macOS 15, gave lifecycle checks their own timeout
  budget, and retained the complete blocking suite for release publication.
- Added regression coverage that prevents lifecycle tests from leaking back
  into the deterministic gate or normal package checks from running twice.

## v1.0.0 — Stable public release (2026-07-17)

- Published the verified package and publication-gate separation as the stable
  LazyBuddy baseline.
- Preserved package-boundary, operational-guidance, security, MCP, receipt,
  marketplace, and legal protections as blocking checks.
- Aligned active plugin, runtime, hook, tooling, and documentation client
  identities with the v1.0.0 release.

## v0.19.0 — Package and publication gate separation (2026-07-17)

- Separated repository-root publication checks from installed package health so
  copied packages remain independent of parent learner documentation.
- Corrected Markdown validation to accept existing file or directory targets
  while continuing to reject empty, missing, and escaping local links.
- Retained package-boundary, operational-guidance, security, manifest, MCP, and
  immutable-marketplace protections as blocking package checks.

## v0.18.0 — Release identity alignment (2026-07-16)

- Aligned CodeBuddy and WorkBuddy manifests, marketplace metadata, MCP server
  metadata, hook/banner text, documentation User-Agent, and package-owned
  tooling metadata with the v0.18.0 release identity.
- Kept the `v017` capability-readiness records as historical fixtures and
  added a v0.18 fixture for the active release contract.
- Defined verifier timeout cleanup as best-effort process-group termination
  for trusted package-owned checks, with detectable-descendant reporting rather
  than a descendant-cleanup guarantee or security-sandbox claim.

## v0.17.0 — LazySeries tooling foundation (2026-07-12)

- Added the package-owned, local-first tooling foundation: host-or-owned
  `rg`/`sg`, repository-native verification, read-only TypeScript/JavaScript
  and Python LSP navigation, and explicitly enabled real CodeGraph.
- Added disabled-by-default Context7 and experimental `grep_app` registration
  fragments. They never alter host configuration or persist credentials.
- Kept all tooling lifecycle state receipt-owned, with safe uninstall and no
  LazyCodex/OmO operational dependency.

## v0.15.0-alpha.3 — Self-contained package cleanup (2026-07-12)

- Released package-only documentation contracts: copied plugin validation no
  longer depends on repository-root `docs/` or `dev/`.
- Updated manifest, marketplace, MCP server, hook, and verification metadata
  to `0.15.0-alpha.3`.

## v0.15.0-alpha.2 — Host Contract and Release Metadata Audit (2026-07-11)

- Clarified CodeBuddy plugin loading, WorkBuddy marketplace/session verification, and the verified local Skill-import/manual-MCP fallback.
- Corrected CodeBuddy command namespace examples to `/lazybuddy:lazy-<command>`.
- Updated manifest, marketplace, MCP server, and release metadata to `0.15.0-alpha.2`.

## v0.15.0-alpha.1 — Fresh Workspace Load Check (2026-07-11)

- Added an exact 14-skill, 14-command, 13-agent, 12-hook, and 6-MCP readiness check.
- Run the check during onboarding and from the host-executed SessionStart hook, so a newly opened repository reports partial plugin loading immediately.

## v0.12.0 — Release Hardening (2026-07-09)

- **Added** final release docs package: root README, quickstart, and final parity report.
- **Recorded** non-trivial v0.12 dogfood replay evidence under `.lazybuddy/runs/dogfood-v0.12/` and `.omo/evidence/task-5-diagnosis-v0-12-lazybuddy.txt`.
- **Verified** release gates in Todo 6: doctor 50/50, aggregate verify `all_pass:true`, MCP smoke 22/22, hook pipeline 16/16, docs check passing, and plugin metadata version `0.12.0`.
- **Documented** honest parity posture: context tooling is a WorkBuddy host substitution, not full LazyCodex codegraph/LSP/Context7 semantic parity.
- **Bumped** installable plugin metadata to `0.12.0`.

## v0.11.0 — Dogfood Run (2026-07-09)

- **Dogfood run completed** — full lifecycle (init-deep → ulw-plan → start-work → verify → review → finalize) on a real task
- **Fixed** stale plugin description in `.workbuddy/settings.json` (suggested enabling plugin when already enabled)
- **Created** `docs/lazybuddy-dogfood-run.md` — comprehensive dogfood report with UX problems, parity gaps, and suggested fixes
- **Discovered G-016** — plan checkbox / state.json task inconsistency (two representations can diverge)
- **Identified 5 v0.12 improvements** — plan sync script, CHANGELOG auto-update, verify auto-events, plan-task sync, finalize cross-check
- **4 events recorded** in events.jsonl: run_created → task_updated → verification_passed → run_completed
- All verification: doctor 47/47, smoke-test 105/105, verify.sh all_pass:true

## v0.10.0 — Migration Planner (2026-07-09)

- **Hardened** `migration-planner` Skill with the 9-step migration workflow + 11 disciplines
- **Created** `lazybuddy-migration-planner` agent
- **Created** 7 migration templates + 3 docs (migration-planner, self-adapter, migration-examples)
- Self-adapter cites 24 source paths and references all known gaps for honesty

## v0.9.0 — Hardening (2026-07-09)

- **Resolved** known gaps G-007 through G-015 (all marked fixed)
- **Hardened** `start-work`: worktree discipline, debugging runtime audit, full DoneClaim/AdversarialVerify JSON schema
- **Hardened** `ulw-loop`: 3-level iteration caps (5/goal, 3/failure, 500/100 total), dynamic steering (7 types), final quality gate, ATLAS delegation model
- **Hardened** `ultrawork`: subagent transition barriers, GREEN-step PR/branch refresh, atomic commits
- **Hardened** `verifier` + `reviewer` + `librarian` (protocols, dimensions, update triggers)
- **Created** `lazybuddy-context-miner` agent (G-015 fix)
- **Created** 4 verification check scripts + 4 protocol docs

## v0.8.0 — MCP Servers & Dashboard (2026-07-09)

- **Implemented** 5 MCP servers (30 tools): `run-ledger`, `parity`, `verification`, `source-map`, `status-dashboard`
- **Populated** `.mcp.json` with all 5 servers (bash command, `required: false`)
- **Created** 5 MCP prompt commands + dashboard mockup + 4 MCP docs
- Note: these servers are WorkBuddy-native (run state, parity, verification) — NOT LazyCodex's context servers (context7/codegraph/lsp/git_bash/grep_app). Context-tooling parity is a tracked gap (G-003, P2).

## v0.7.0 — State Ledger & Autonomous Loop (2026-07-09)

- **Created** `.lazybuddy/runs/<run_id>/` state tree (state.json, events.jsonl, checkpoints, evidence, verification, review, agent_outputs, artifacts, memory_updates)
- **Implemented** 10 state scripts + 5 loop scripts (create-run, load-run, update-task, append-event, checkpoint, recover-run, summarize-run, validate-state, list-runs, latest-run; next-task, run-cycle, classify-failure, create-repair-task, finalize-run)
- **Created** 5 docs (loop-protocol, checkpoint-format, runbook, state-schema, run-log-example)
- **Updated** 5 skills with State Ledger Integration sections
- End-to-end ledger test verified (create → plan/tasks → next-task → checkpoint → stop-gate blocks → finalize refuses → events populated)

## v0.6.0 — Hooks & Safety Gates (2026-07-09)

- **Implemented** 12 lifecycle hooks with real enforcement logic (3 enforcement + 9 advisory)
- Enforcement: `Stop` (stop-gate blocks premature completion), `SubagentStop` (evidence verification, max 3 retries), `PreToolUse` (denies secrets/destructive ops)
- Advisory: SessionStart, UserPromptSubmit, PostToolUse, PostToolUseFailure, PreCompact, StopFailure, TaskCreated, TaskCompleted, SubagentStart
- All 12 hook scripts executable; manual test plan passed

## v0.5.0 — Subagents & Orchestration (2026-07-09)

- **Created** 13 agent role definitions (8 LazyCodex-mapped + 5 WorkBuddy-native)
- Valid YAML frontmatter (model, effort, maxTurns, tools, disallowedTools, isolation) on all agents
- Read-only enforcement on verifier/reviewer/gate-reviewer/security-auditor; `disallowedTools:[Agent]` on implementer
- Created 4 orchestration docs (agent-inventory, agent-orchestration, handoff-protocol, parallelism-policy)

## v0.4.0 — Skills & Commands (2026-07-09)

- **Ported** 14 skills from LazyCodex with full WorkBuddy-native adaptation (init-deep, ulw-plan, start-work, ulw-loop, ultrawork, review-work, programming, remove-ai-slops, git-master, debugging, verifier, reviewer, librarian, migration-planner)
- **Wrote** 8 command files replacing v0.3 placeholders
- Tool translation applied across all files (multi_agent_v1 → Agent tool, .omo/ → .lazybuddy/, ${PLUGIN_ROOT} → ${CODEBUDDY_PLUGIN_ROOT}, AGENTS.md → workbuddy.md)

## v0.3.0 — Plugin Scaffold (2026-07-09)

- **Created** plugin structure: `.codebuddy-plugin/plugin.json`, component directories
- **Created** 8 placeholder commands + 8 placeholder skills (stubs for v0.4)
- **Created** hooks scaffold (`hooks/hooks.json`) — 12 event types (populated with real commands in v0.6)
- **Created** MCP scaffold (`.mcp.json`) — `mcpServers` populated with 5 servers in v0.8
- **Created** validation scripts: plugin-doctor, smoke-test, docs-check, parity-check
- _Note: at v0.3, components were placeholders. Real runtime behavior arrived in v0.4+._

---

_Versioning follows semantic versioning from v1.0.0 onward. Historical v0.x
entries remain as the pre-stable development record._
